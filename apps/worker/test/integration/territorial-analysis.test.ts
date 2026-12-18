import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, withTenantTransaction, type Pool } from "@civitas/db";
import type { EventEnvelope } from "@civitas/contracts";
import {
  claimFairJob,
  executeTerritorialJob,
  handleTerritorialMessage,
  recoverExpiredLeases,
  renewQueueLease,
  territorialSchedulerConfig,
  type TerritorialClaim,
  type TerritorialMessage,
} from "../../src/territorial-analysis.ts";

const logger = { info: () => {}, warn: () => {}, error: () => {} };
const config = { ...territorialSchedulerConfig({}), leaseSeconds: 45 };

const geospatialUrl = process.env.TEST_GEOSPATIAL_DATABASE_URL;
const migrationUrl = process.env.TEST_GEOSPATIAL_MIGRATION_URL;
const schedulerUrl = process.env.TEST_GEOSPATIAL_SCHEDULER_DATABASE_URL;
const enabled = Boolean(geospatialUrl && migrationUrl && schedulerUrl);

function requestedEvent(tenantId: string, assessmentId: string): Uint8Array {
  const envelope = {
    eventId: randomUUID(),
    eventType: "geospatial.territorial-assessment.analysis.requested",
    schemaVersion: 1,
    tenantId,
    actor: { type: "user", id: randomUUID() },
    aggregate: { type: "territorial_assessment", id: assessmentId, version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    data: { assessmentId, generation: 1 },
  } satisfies EventEnvelope;
  return new TextEncoder().encode(JSON.stringify(envelope));
}

function fakeMessage(data: Uint8Array) {
  const calls = { ack: 0, naks: [] as Array<number | undefined> };
  const message: TerritorialMessage = {
    subject:
      "civitas.events.geospatial.territorial-assessment.analysis.requested",
    data,
    info: { deliveryCount: 1 },
    ack: () => {
      calls.ack += 1;
    },
    nak: (delay?: number) => {
      calls.naks.push(delay);
    },
    working: () => {},
  };
  return { message, calls };
}

describe.skipIf(!enabled)("territorial analysis scheduler", () => {
  let pool: Pool;
  let schedulerPool: Pool;

  beforeAll(async () => {
    const { runMigrations } = await import("@civitas/db");
    await runMigrations({
      connectionString: migrationUrl!,
      migrationsDir: path.resolve(
        import.meta.dirname,
        "../../../geospatial/migrations",
      ),
    });
    pool = createPool({
      connectionString: geospatialUrl!,
      applicationName: "test-territorial-app",
    });
    schedulerPool = createPool({
      connectionString: schedulerUrl!,
      applicationName: "test-territorial-scheduler",
    });
  });

  afterAll(async () => {
    await schedulerPool?.end();
    await pool?.end();
  });

  beforeEach(async () => {
    const pg = (await import("pg")).default;
    const client = new pg.Client({ connectionString: migrationUrl });
    await client.connect();
    try {
      await client.query(
        "TRUNCATE TABLE layers, import_jobs, layer_features, outbox, risks, territorial_assessments CASCADE",
      );
    } finally {
      await client.end();
    }
  });

  interface Fixture {
    tenantId: string;
    userId: string;
    assessmentId: string;
  }

  async function seedAssessment(
    tenantId: string = randomUUID(),
    userId: string = randomUUID(),
  ): Promise<Fixture> {
    const assessmentId = await withTenantTransaction(
      pool,
      { tenantId, actorId: userId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO territorial_assessments
             (tenant_id, reference, title, geometry, created_by, analysis_status)
           VALUES ($1, $2, 'Riverside site',
                   ST_Transform(ST_SetSRID(ST_MakeEnvelope(-40050, 164600, -39950, 164700, 3763), 3763), 4326),
                   $3, 'queued')
           RETURNING id`,
          [tenantId, `TA-2026-${randomUUID().slice(0, 8).toUpperCase()}`, userId],
        );
        const id = result.rows[0]!.id;
        await client.query(
          `INSERT INTO territorial_analysis_queue
             (assessment_id, tenant_id, generation, correlation_id)
           VALUES ($1, $2, 1, $3)`,
          [id, tenantId, randomUUID()],
        );
        return id;
      },
    );
    return { tenantId, userId, assessmentId };
  }

  async function claim(perTenant = 1) {
    return claimFairJob(schedulerPool, {
      owner: "test-worker",
      leaseSeconds: config.leaseSeconds,
      perTenantConcurrency: perTenant,
    });
  }

  function deps(published: unknown[] = []) {
    return {
      geospatialPool: pool,
      publishRealtime: async (_tenantId: string, notification: unknown) => {
        published.push(notification);
      },
      logger,
    };
  }

  async function run(claim: TerritorialClaim) {
    return executeTerritorialJob(deps(), {
      ...claim,
      leaseSeconds: config.leaseSeconds,
    });
  }

  async function readAssessment(fixture: Fixture) {
    return withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        const result = await client.query<{
          analysis_status: string;
          status: string | null;
          analysis: { layerIntersections: unknown[] } | null;
          version: number;
          analysis_lease_token: string | null;
        }>(
          `SELECT analysis_status, status, analysis, version,
                  analysis_lease_token
           FROM territorial_assessments WHERE id = $1`,
          [fixture.assessmentId],
        );
        const outbox = await client.query<{ event_type: string }>(
          "SELECT event_type FROM outbox ORDER BY occurred_at",
        );
        return { row: result.rows[0]!, outbox: outbox.rows };
      },
    );
  }

  it("claims fairly across tenants instead of draining one backlog", async () => {
    const alpha = await seedAssessment();
    await seedAssessment(alpha.tenantId, alpha.userId);
    await seedAssessment(alpha.tenantId, alpha.userId);
    const beta = await seedAssessment();

    const first = await claim();
    const second = await claim();
    expect(first.status).toBe("claimed");
    expect(second.status).toBe("claimed");
    if (first.status !== "claimed" || second.status !== "claimed") return;
    // Per-tenant limit 1: beta must get a slot even though alpha has a backlog.
    const expectedTenants: string[] = [alpha.tenantId, beta.tenantId];
    expect([first.tenantId, second.tenantId].sort()).toEqual(
      expectedTenants.sort(),
    );
    // Both tenants are now at their limit.
    expect((await claim()).status).toBe("empty");
  });

  it("enforces the per-tenant limit under concurrent claims", async () => {
    await seedAssessment();
    const outcomes = await Promise.all([claim(), claim(), claim()]);
    expect(outcomes.filter((outcome) => outcome.status === "claimed")).toHaveLength(
      1,
    );
  });

  it("processes once and fences duplicate or stale attempts", async () => {
    const fixture = await seedAssessment();
    const claimed = await claim();
    if (claimed.status !== "claimed") throw new Error("expected claim");

    expect(await run(claimed)).toBe("completed");
    const first = await readAssessment(fixture);
    expect(first.row.analysis_status).toBe("completed");
    expect(first.row.status).toBe("completed");
    expect(first.outbox.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.analysis.completed",
    ]);

    // Duplicate attempt with the same claim cannot touch the snapshot.
    expect(await run(claimed)).toBe("skipped");
    const second = await readAssessment(fixture);
    expect(second.row.version).toBe(first.row.version);
    expect(second.outbox).toHaveLength(1);
  });

  it("renews only an owned lease", async () => {
    const fixture = await seedAssessment();
    const claimed = await claim();
    if (claimed.status !== "claimed") throw new Error("expected claim");
    expect(
      await renewQueueLease(schedulerPool, {
        assessmentId: claimed.assessmentId,
        leaseToken: claimed.leaseToken,
        leaseSeconds: 45,
      }),
    ).toBe(true);
    expect(
      await renewQueueLease(schedulerPool, {
        assessmentId: claimed.assessmentId,
        leaseToken: randomUUID(),
        leaseSeconds: 45,
      }),
    ).toBe(false);
    expect(fixture.assessmentId).toBe(claimed.assessmentId);
  });

  it("rejects a cross-tenant attempt without touching the assessment", async () => {
    const fixture = await seedAssessment();
    const claimed = await claim();
    if (claimed.status !== "claimed") throw new Error("expected claim");
    const outcome = await executeTerritorialJob(deps(), {
      ...claimed,
      tenantId: randomUUID(),
      leaseSeconds: config.leaseSeconds,
    });
    expect(outcome).toBe("skipped");
    const state = await readAssessment(fixture);
    expect(state.row.analysis_status).toBe("queued");
    expect(state.row.version).toBe(1);
  });

  it("acks valid wake-ups and never acks a failed dead-letter", async () => {
    const fixture = await seedAssessment();
    const wakes: string[] = [];
    let deadLetterFails = true;
    const handlerDeps = {
      ...deps(),
      onWake: () => wakes.push("wake"),
      publishDeadLetter: async () => {
        if (deadLetterFails) throw new Error("broker down");
      },
    };
    const valid = fakeMessage(requestedEvent(fixture.tenantId, fixture.assessmentId));
    await handleTerritorialMessage(handlerDeps, valid.message);
    expect(valid.calls.ack).toBe(1);
    expect(wakes).toHaveLength(1);

    const invalid = fakeMessage(new TextEncoder().encode("{not json"));
    await handleTerritorialMessage(handlerDeps, invalid.message);
    expect(invalid.calls.ack).toBe(0);
    expect(invalid.calls.naks).toEqual([1_000]);

    deadLetterFails = false;
    const retried = fakeMessage(new TextEncoder().encode("{not json"));
    await handleTerritorialMessage(handlerDeps, retried.message);
    expect(retried.calls.ack).toBe(1);
  });

  function schedulerOptions() {
    return {
      schedulerPool,
      geospatialPool: pool,
      publishRealtime: async () => {},
      logger,
      config,
      owner: "test-worker",
    };
  }

  async function expireClaimedJob(
    fixture: Fixture,
    claimed: TerritorialClaim,
    attempts: number,
  ): Promise<void> {
    await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        await client.query(
          `UPDATE territorial_assessments
           SET analysis_status = 'processing', analysis_lease_token = $2,
               analysis_lease_until = now() + interval '1 minute'
           WHERE id = $1`,
          [fixture.assessmentId, claimed.leaseToken],
        );
      },
    );
    await schedulerPool.query(
      `UPDATE territorial_analysis_queue
       SET lease_until = now() - interval '1 minute', attempts = $2
       WHERE assessment_id = $1`,
      [fixture.assessmentId, attempts],
    );
  }

  it("recovers an expired lease and requeues the job durably", async () => {
    const fixture = await seedAssessment();
    const claimed = await claim();
    if (claimed.status !== "claimed") throw new Error("expected claim");
    await expireClaimedJob(fixture, claimed, 1);

    await recoverExpiredLeases(schedulerOptions());
    const recovered = await readAssessment(fixture);
    expect(recovered.row.analysis_status).toBe("queued");
    expect(recovered.row.analysis_lease_token).toBeNull();
    expect(recovered.outbox.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.analysis.requested",
    ]);

    // Idempotent: a second sweep finds nothing to do.
    await recoverExpiredLeases(schedulerOptions());
    expect((await readAssessment(fixture)).outbox).toHaveLength(1);

    // Skip the retry backoff for the test.
    await schedulerPool.query(
      "UPDATE territorial_analysis_queue SET next_attempt_at = now() WHERE assessment_id = $1",
      [fixture.assessmentId],
    );
    const reclaimed = await claim();
    if (reclaimed.status !== "claimed") throw new Error("expected reclaim");
    expect(await run(reclaimed)).toBe("completed");
  });

  it("fails a job terminally when the attempt limit is exhausted", async () => {
    const fixture = await seedAssessment();
    const claimed = await claim();
    if (claimed.status !== "claimed") throw new Error("expected claim");
    await expireClaimedJob(fixture, claimed, config.maxAttempts);

    await recoverExpiredLeases(schedulerOptions());
    const failed = await readAssessment(fixture);
    expect(failed.row.analysis_status).toBe("failed");
    expect(failed.outbox.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.analysis.failed",
    ]);
    const queue = await schedulerPool.query(
      "SELECT assessment_id FROM territorial_analysis_queue WHERE assessment_id = $1",
      [fixture.assessmentId],
    );
    expect(queue.rowCount).toBe(0);
  });

  it("returns no rows without tenant context (RLS)", async () => {
    await seedAssessment();
    expect(
      (await pool.query("SELECT id FROM territorial_assessments")).rowCount,
    ).toBe(0);
    expect(
      (await pool.query("SELECT assessment_id FROM territorial_analysis_queue"))
        .rowCount,
    ).toBe(0);
  });
});
