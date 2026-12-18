import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, withTenantTransaction, type Pool } from "@civitas/db";
import type { EventEnvelope } from "@civitas/contracts";
import {
  TERRITORIAL_MAX_DELIVERIES,
  handleTerritorialMessage,
  processTerritorialAnalysis,
  type TerritorialMessage,
} from "../../src/territorial-analysis.ts";

const logger = { info: () => {}, warn: () => {}, error: () => {} };

const geospatialUrl = process.env.TEST_GEOSPATIAL_DATABASE_URL;
const geospatialMigrationUrl = process.env.TEST_GEOSPATIAL_MIGRATION_URL;
const enabled = Boolean(geospatialUrl && geospatialMigrationUrl);

function requestedEvent(
  tenantId: string,
  assessmentId: string,
  generation = 1,
): Uint8Array {
  const envelope = {
    eventId: randomUUID(),
    eventType: "geospatial.territorial-assessment.analysis.requested",
    schemaVersion: 1,
    tenantId,
    actor: { type: "user", id: randomUUID() },
    aggregate: { type: "territorial_assessment", id: assessmentId, version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    data: { assessmentId, generation },
  } satisfies EventEnvelope;
  return new TextEncoder().encode(JSON.stringify(envelope));
}

function fakeMessage(
  data: Uint8Array,
  deliveryCount: number,
): {
  message: TerritorialMessage;
  calls: { ack: number; naks: Array<number | undefined>; working: number };
} {
  const calls = { ack: 0, naks: [] as Array<number | undefined>, working: 0 };
  return {
    calls,
    message: {
      subject:
        "civitas.events.geospatial.territorial-assessment.analysis.requested",
      data,
      info: { deliveryCount },
      ack: () => {
        calls.ack += 1;
      },
      nak: (delay?: number) => {
        calls.naks.push(delay);
      },
      working: () => {
        calls.working += 1;
      },
    },
  };
}

describe.skipIf(!enabled)("territorial analysis worker", () => {
  let pool: Pool;

  beforeAll(async () => {
    const { runMigrations } = await import("@civitas/db");
    await runMigrations({
      connectionString: geospatialMigrationUrl!,
      migrationsDir: path.resolve(
        import.meta.dirname,
        "../../../geospatial/migrations",
      ),
    });
    pool = createPool({
      connectionString: geospatialUrl!,
      applicationName: "test-territorial-worker",
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    const pg = (await import("pg")).default;
    const client = new pg.Client({ connectionString: geospatialMigrationUrl });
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
    tenantId = randomUUID(),
    userId = randomUUID(),
  ): Promise<Fixture> {
    const assessmentId = await withTenantTransaction(
      pool,
      { tenantId, actorId: userId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO territorial_assessments
             (tenant_id, reference, title, geometry, created_by, analysis_status)
           VALUES ($1, 'TA-2026-TEST0001', 'Riverside site',
                   ST_Transform(ST_SetSRID(ST_MakeEnvelope(-40050, 164600, -39950, 164700, 3763), 3763), 4326),
                   $2, 'queued')
           RETURNING id`,
          [tenantId, userId],
        );
        return result.rows[0]!.id;
      },
    );
    return { tenantId, userId, assessmentId };
  }

  async function seedLayerFixture(fixture: Fixture): Promise<void> {
    await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        const layer = await client.query<{ id: string }>(
          `INSERT INTO layers (tenant_id, slug, name, category, created_by)
           VALUES ($1, 'zoning', 'Municipal zoning', 'territorial', $2)
           RETURNING id`,
          [fixture.tenantId, fixture.userId],
        );
        const layerId = layer.rows[0]!.id;
        const job = await client.query<{ id: string }>(
          `INSERT INTO import_jobs
             (tenant_id, layer_id, source_name, spool_path, checksum_sha256,
              bytes, created_by, status)
           VALUES ($1, $2, 'zoning.geojson', '/dev/null', 'fixture', 0, $3, 'completed')
           RETURNING id`,
          [fixture.tenantId, layerId, fixture.userId],
        );
        // Left half of the assessment square: 5 000 m².
        await client.query(
          `INSERT INTO layer_features
             (tenant_id, layer_id, import_job_id, geometry, properties)
           VALUES ($1, $2, $3,
                   ST_Transform(ST_SetSRID(ST_MakeEnvelope(-40050, 164600, -40000, 164700, 3763), 3763), 4326),
                   '{"name":"Urban core"}')`,
          [fixture.tenantId, layerId, job.rows[0]!.id],
        );
        for (const [name, status] of [
          ["Flood zone", "published"],
          ["Retired flood zone", "archived"],
        ] as const) {
          await client.query(
            `INSERT INTO risks
               (tenant_id, name, category, probability, severity, exposure,
                status, geometry, created_by)
             VALUES ($1, $2, 'flood', 3, 4, 3, $3,
                     ST_Transform(ST_SetSRID(ST_MakeEnvelope(-40050, 164600, -39950, 164700, 3763), 3763), 4326),
                     $4)`,
            [fixture.tenantId, name, status, fixture.userId],
          );
        }
      },
    );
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

  async function readAssessment(fixture: Fixture) {
    return withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        const result = await client.query<{
          analysis_status: string;
          status: string | null;
          area_m2: number | null;
          centroid_easting: number | null;
          analysis: {
            layerIntersections: unknown[];
            riskIntersections: unknown[];
            limits?: { layerTruncated: boolean; riskTruncated: boolean };
          } | null;
          analysis_error: string | null;
          analysis_generation: number;
          version: number;
        }>(
          `SELECT analysis_status, status, area_m2, centroid_easting, analysis,
                  analysis_error, analysis_generation, version
           FROM territorial_assessments WHERE id = $1`,
          [fixture.assessmentId],
        );
        const outbox = await client.query<{ event_type: string; payload: EventEnvelope }>(
          "SELECT event_type, payload FROM outbox ORDER BY occurred_at",
        );
        return { row: result.rows[0]!, outbox: outbox.rows };
      },
    );
  }

  it("computes the full snapshot, then ignores duplicate delivery", async () => {
    const fixture = await seedAssessment();
    await seedLayerFixture(fixture);
    const published: unknown[] = [];
    const input = {
      tenantId: fixture.tenantId,
      assessmentId: fixture.assessmentId,
      generation: 1,
      correlationId: randomUUID(),
    };

    expect(await processTerritorialAnalysis(deps(published), input)).toBe(
      "completed",
    );
    const first = await readAssessment(fixture);
    expect(first.row.analysis_status).toBe("completed");
    expect(first.row.status).toBe("completed");
    expect(first.row.area_m2).toBeCloseTo(10000, 1);
    expect(first.row.centroid_easting).toBeCloseTo(-40000, 0);
    expect(first.row.analysis!.layerIntersections).toHaveLength(1);
    expect(first.row.analysis!.riskIntersections).toHaveLength(1);
    expect(first.row.analysis!.limits).toMatchObject({
      layerTruncated: false,
      riskTruncated: false,
    });
    expect(first.outbox.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.analysis.completed",
    ]);
    expect(first.outbox[0]!.payload).toMatchObject({
      tenantId: fixture.tenantId,
      aggregate: { type: "territorial_assessment", id: fixture.assessmentId },
      data: { assessmentId: fixture.assessmentId, generation: 1 },
    });
    expect(published).toHaveLength(1); // processing hint only; completion is durable

    // A duplicate event must not create another snapshot or terminal event.
    expect(await processTerritorialAnalysis(deps(), input)).toBe("skipped");
    const second = await readAssessment(fixture);
    expect(second.row.version).toBe(first.row.version);
    expect(second.outbox).toHaveLength(1);
  });

  it("rejects events whose tenant does not own the assessment", async () => {
    const fixture = await seedAssessment();
    const otherTenant = randomUUID();
    const outcome = await processTerritorialAnalysis(deps(), {
      tenantId: otherTenant,
      assessmentId: fixture.assessmentId,
      generation: 1,
      correlationId: randomUUID(),
    });
    expect(outcome).toBe("skipped");
    const state = await readAssessment(fixture);
    expect(state.row.analysis_status).toBe("queued");
    expect(state.row.version).toBe(1);
  });

  it("ignores stale generations and live leases, reclaims expired leases", async () => {
    const fixture = await seedAssessment();
    await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        await client.query(
          `UPDATE territorial_assessments
           SET analysis_generation = 2, analysis_status = 'processing',
               analysis_lease_until = now() + interval '1 minute'
           WHERE id = $1`,
          [fixture.assessmentId],
        );
      },
    );
    const base = {
      tenantId: fixture.tenantId,
      assessmentId: fixture.assessmentId,
      correlationId: randomUUID(),
    };
    expect(
      await processTerritorialAnalysis(deps(), { ...base, generation: 1 }),
    ).toBe("skipped");
    expect(
      await processTerritorialAnalysis(deps(), { ...base, generation: 2 }),
    ).toBe("busy");

    await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        await client.query(
          `UPDATE territorial_assessments
           SET analysis_lease_until = now() - interval '1 minute'
           WHERE id = $1`,
          [fixture.assessmentId],
        );
      },
    );
    expect(
      await processTerritorialAnalysis(deps(), { ...base, generation: 2 }),
    ).toBe("completed");
  });

  it("releases a failed analysis for retry and records a bounded error", async () => {
    const fixture = await seedAssessment();
    await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        await client.query(
          `UPDATE territorial_assessments
           SET geometry = ST_SetSRID(
             ST_GeomFromText('POLYGON((0 0, 1 1, 1 0, 0 1, 0 0))'), 4326)
           WHERE id = $1`,
          [fixture.assessmentId],
        );
      },
    );
    await expect(
      processTerritorialAnalysis(deps(), {
        tenantId: fixture.tenantId,
        assessmentId: fixture.assessmentId,
        generation: 1,
        correlationId: randomUUID(),
      }),
    ).rejects.toThrow(/Invalid polygon/);

    const failed = await readAssessment(fixture);
    expect(failed.row.analysis_status).toBe("queued");
    expect(failed.row.analysis_error).toBe(
      "The stored polygon could not be analysed",
    );
    expect(failed.outbox).toHaveLength(0);
  });

  it("does not let one tenant's stuck job starve another tenant", async () => {
    const stuck = await seedAssessment();
    const healthy = await seedAssessment();
    await withTenantTransaction(
      pool,
      { tenantId: stuck.tenantId, actorId: stuck.userId },
      async (client) => {
        await client.query(
          `UPDATE territorial_assessments
           SET analysis_status = 'processing',
               analysis_lease_until = now() + interval '1 minute'
           WHERE id = $1`,
          [stuck.assessmentId],
        );
      },
    );
    expect(
      await processTerritorialAnalysis(deps(), {
        tenantId: stuck.tenantId,
        assessmentId: stuck.assessmentId,
        generation: 1,
        correlationId: randomUUID(),
      }),
    ).toBe("busy");
    expect(
      await processTerritorialAnalysis(deps(), {
        tenantId: healthy.tenantId,
        assessmentId: healthy.assessmentId,
        generation: 1,
        correlationId: randomUUID(),
      }),
    ).toBe("completed");
  });

  it("handles valid, duplicate, invalid and exhausted messages", async () => {
    const fixture = await seedAssessment();
    const deadLetters: string[] = [];
    const handlerDeps = {
      ...deps(),
      publishDeadLetter: async (subject: string) => {
        deadLetters.push(subject);
      },
    };

    const valid = fakeMessage(
      requestedEvent(fixture.tenantId, fixture.assessmentId),
      1,
    );
    await handleTerritorialMessage(handlerDeps, valid.message);
    expect(valid.calls.ack).toBe(1);
    expect(valid.calls.working).toBe(1);

    const duplicate = fakeMessage(
      requestedEvent(fixture.tenantId, fixture.assessmentId),
      2,
    );
    await handleTerritorialMessage(handlerDeps, duplicate.message);
    expect(duplicate.calls.ack).toBe(1);

    const invalid = fakeMessage(new TextEncoder().encode("{not json"), 1);
    await handleTerritorialMessage(handlerDeps, invalid.message);
    expect(invalid.calls.ack).toBe(1);
    expect(deadLetters).toHaveLength(1);

    // Exhausted delivery on a broken assessment: failed state + DLQ + ack.
    const broken = await seedAssessment();
    await withTenantTransaction(
      pool,
      { tenantId: broken.tenantId, actorId: broken.userId },
      async (client) => {
        await client.query(
          `UPDATE territorial_assessments
           SET geometry = ST_SetSRID(
             ST_GeomFromText('POLYGON((0 0, 1 1, 1 0, 0 1, 0 0))'), 4326)
           WHERE id = $1`,
          [broken.assessmentId],
        );
      },
    );
    const exhausted = fakeMessage(
      requestedEvent(broken.tenantId, broken.assessmentId),
      TERRITORIAL_MAX_DELIVERIES,
    );
    await handleTerritorialMessage(handlerDeps, exhausted.message);
    expect(exhausted.calls.ack).toBe(1);
    expect(deadLetters).toHaveLength(2);
    const failed = await readAssessment(broken);
    expect(failed.row.analysis_status).toBe("failed");
    expect(failed.outbox.map((event) => event.event_type)).toEqual([
      "geospatial.territorial-assessment.analysis.failed",
    ]);

    // A transient failure before the limit is nacked with backoff.
    const transient = await seedAssessment();
    await withTenantTransaction(
      pool,
      { tenantId: transient.tenantId, actorId: transient.userId },
      async (client) => {
        await client.query(
          `UPDATE territorial_assessments
           SET geometry = ST_SetSRID(
             ST_GeomFromText('POLYGON((0 0, 1 1, 1 0, 0 1, 0 0))'), 4326)
           WHERE id = $1`,
          [transient.assessmentId],
        );
      },
    );
    const retryable = fakeMessage(
      requestedEvent(transient.tenantId, transient.assessmentId),
      1,
    );
    await handleTerritorialMessage(handlerDeps, retryable.message);
    expect(retryable.calls.ack).toBe(0);
    expect(retryable.calls.naks).toEqual([1_000]);
  });

  it("returns no rows without tenant context (RLS)", async () => {
    await seedAssessment();
    const result = await pool.query("SELECT id FROM territorial_assessments");
    expect(result.rowCount).toBe(0);
  });
});
