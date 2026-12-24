import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { eventEnvelopeSchema, permissionsForRole } from "@civitas/contracts";
import { withTenantTransaction } from "@civitas/db";
import {
  createParticipationTestApp,
  databaseUrl,
  integrationEnabled,
  migrateParticipationTestDatabase,
  resetParticipationTestDatabase,
  tokenFor,
  type ParticipationTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("participation outbox events", () => {
  let test: ParticipationTestApp;
  let adminToken: string;

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp();
    adminToken = await tokenFor(test.keys, test.alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  async function outboxEvents(): Promise<
    { event_type: string; payload: Record<string, unknown> }[]
  > {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<{
            event_type: string;
            payload: Record<string, unknown>;
          }>("SELECT event_type, payload FROM outbox ORDER BY occurred_at, id")
        ).rows,
    );
  }

  const cyclePayload = {
    name: "OP 2027",
    description: "Orçamento participativo",
    year: 2027,
    budgetCents: 10_000_000,
    minProposalCents: 100_000,
    maxProposalCents: 500_000,
    submissionOpensAt: "2027-01-01T00:00:00.000Z",
    submissionClosesAt: "2027-02-01T00:00:00.000Z",
    reviewClosesAt: "2027-02-15T00:00:00.000Z",
    votingOpensAt: "2027-03-01T00:00:00.000Z",
    votingClosesAt: "2027-03-31T00:00:00.000Z",
  };

  it("emits exactly one documented event per cycle transition, with identifiers only", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(adminToken),
      payload: cyclePayload,
    });
    expect(created.statusCode).toBe(201);
    const cycle = created.json() as { id: string; version: number };
    expect(await outboxEvents()).toHaveLength(0);

    const steps: [string, string][] = [
      ["publish", "participation.cycle.published"],
      ["close_submission", ""],
      ["open_voting", "participation.voting.opened"],
      ["close_voting", "participation.voting.closed"],
    ];
    let version = cycle.version;
    for (const [action, expectedEvent] of steps) {
      const response = await test.built.app.inject({
        method: "POST",
        url: `/participation/cycles/${cycle.id}/transition`,
        headers: auth(adminToken),
        payload: { action, expectedVersion: version },
      });
      expect(response.statusCode).toBe(200);
      version = (response.json() as { version: number }).version;
      const events = await outboxEvents();
      if (expectedEvent) {
        expect(events.at(-1)?.event_type).toBe(expectedEvent);
      }
      const counts = events.reduce<Record<string, number>>((acc, event) => {
        acc[event.event_type] = (acc[event.event_type] ?? 0) + 1;
        return acc;
      }, {});
      expect(Object.values(counts).every((count) => count === 1)).toBe(true);
    }

    const events = await outboxEvents();
    expect(events.map((event) => event.event_type)).toEqual([
      "participation.cycle.published",
      "participation.voting.opened",
      "participation.voting.closed",
    ]);
    for (const event of events) {
      expect(event.payload).toMatchObject({
        eventType: event.event_type,
        tenantId: test.alpha.tenantId,
        schemaVersion: 1,
        aggregate: { type: "budget_cycle", id: cycle.id },
        data: { cycleId: cycle.id },
      });
      // The worker relay parses every payload against this envelope; a flat
      // shape would be retained forever instead of published.
      expect(eventEnvelopeSchema.parse(event.payload)).toMatchObject({
        eventType: event.event_type,
        tenantId: test.alpha.tenantId,
      });
      const raw = JSON.stringify(event.payload);
      expect(raw).not.toContain("Orçamento participativo");
      expect(raw).not.toContain("internal");
      expect(raw).not.toContain("subject_hash");
    }

    // The relay role (worker) must be able to read and mark these rows under
    // RLS; the credentials come from the configured relay URL, retargeted at
    // the test database.
    const relayUrl = process.env.PARTICIPATION_RELAY_DATABASE_URL;
    if (relayUrl) {
      const relayTarget = new URL(relayUrl);
      const testTarget = new URL(databaseUrl!);
      relayTarget.hostname = testTarget.hostname;
      relayTarget.port = testTarget.port;
      relayTarget.pathname = testTarget.pathname;
      const relay = new pg.Client({ connectionString: relayTarget.toString() });
      await relay.connect();
      try {
        const pending = await relay.query<{ id: string }>(
          "SELECT id FROM outbox WHERE published_at IS NULL",
        );
        expect(pending.rowCount).toBe(3);
        const marked = await relay.query(
          "UPDATE outbox SET published_at = now() WHERE id = $1 RETURNING published_at",
          [pending.rows[0]!.id],
        );
        expect(marked.rowCount).toBe(1);
      } finally {
        await relay.end();
      }
    }
  });

  it("emits meeting and resolution events without minutes or motion content", async () => {
    const meeting = await test.built.app.inject({
      method: "POST",
      url: "/assemblies",
      headers: auth(adminToken),
      payload: {
        title: "Ordinary assembly session",
        description: "Monthly municipal assembly",
        type: "ordinary",
        startsAt: "2027-01-10T10:00:00.000Z",
        location: "Council chamber",
      },
    });
    expect(meeting.statusCode).toBe(201);
    const meetingId = (meeting.json() as { id: string }).id;
    expect(await outboxEvents()).toHaveLength(0);

    expect(
      (
        await test.built.app.inject({
          method: "POST",
          url: `/assemblies/${meetingId}/transition`,
          headers: auth(adminToken),
          payload: { status: "scheduled", expectedVersion: 1 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await test.built.app.inject({
          method: "POST",
          url: `/assemblies/${meetingId}/transition`,
          headers: auth(adminToken),
          payload: { status: "published", expectedVersion: 2 },
        })
      ).statusCode,
    ).toBe(200);
    let events = await outboxEvents();
    expect(events.map((event) => event.event_type)).toEqual([
      "participation.meeting.published",
    ]);

    const item = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meetingId}/agenda-items`,
      headers: auth(adminToken),
      payload: { position: 1, title: "Budget approval" },
    });
    const itemId = (item.json() as { id: string }).id;
    const motion = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meetingId}/agenda-items/${itemId}/motions`,
      headers: auth(adminToken),
      payload: { text: "Approve the annual budget" },
    });
    const motionId = (motion.json() as { id: string }).id;
    for (const [status, expectedVersion] of [
      ["submitted", 1],
      ["approved", 2],
    ] as const) {
      expect(
        (
          await test.built.app.inject({
            method: "POST",
            url: `/assemblies/${meetingId}/agenda-items/${itemId}/motions/${motionId}/status`,
            headers: auth(adminToken),
            payload: {
              status,
              expectedVersion,
              decisionText: "Recorded in session",
            },
          })
        ).statusCode,
      ).toBe(200);
    }
    expect(
      (
        await test.built.app.inject({
          method: "POST",
          url: `/assemblies/${meetingId}/agenda-items/${itemId}/motions/${motionId}/voting-records`,
          headers: auth(adminToken),
          payload: {
            outcome: "approved",
            votesFor: 7,
            votesAgainst: 2,
            abstentions: 1,
          },
        })
      ).statusCode,
    ).toBe(201);

    events = await outboxEvents();
    expect(events.map((event) => event.event_type)).toEqual([
      "participation.meeting.published",
      "participation.resolution.recorded",
    ]);
    const resolution = events[1]!.payload;
    expect(eventEnvelopeSchema.parse(resolution)).toMatchObject({
      eventType: "participation.resolution.recorded",
      tenantId: test.alpha.tenantId,
    });
    expect(resolution).toMatchObject({
      data: {
        meetingId,
        motionId,
        outcome: "approved",
      },
    });
    const raw = JSON.stringify(resolution);
    expect(raw).not.toContain("Approve the annual budget");
    expect(raw).not.toContain("Recorded in session");
    expect(raw).not.toContain("votesFor");
  });
});
