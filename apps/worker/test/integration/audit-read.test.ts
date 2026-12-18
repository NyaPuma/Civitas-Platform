import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, withTenantTransaction, type Pool } from "@civitas/db";
import type { TenantContext } from "@civitas/tenancy";
import { listAuditEvents } from "../../src/audit-read.ts";
import {
  auditUrl,
  integrationEnabled,
  migrateWorkerTestDatabases,
  resetWorkerTestDatabases,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("audit read model", () => {
  let pool: Pool;

  beforeAll(async () => {
    await migrateWorkerTestDatabases();
    pool = createPool({
      connectionString: auditUrl!,
      applicationName: "test-audit-read",
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await resetWorkerTestDatabases();
  });

  async function seed(tenantId: string, eventType: string): Promise<void> {
    await withTenantTransaction(
      pool,
      { tenantId, actorId: randomUUID() },
      async (client) => {
        await client.query(
          `INSERT INTO audit_events
             (event_id, tenant_id, event_type, actor_type, actor_id,
              aggregate_type, aggregate_id, aggregate_version, occurred_at, payload)
           VALUES ($1, $2, $3, 'user', $4, 'incident', $5, 1, now(), '{}')`,
          [randomUUID(), tenantId, eventType, randomUUID(), randomUUID()],
        );
      },
    );
  }

  function contextFor(tenantId: string): TenantContext {
    return {
      tenantId,
      userId: randomUUID(),
      sessionId: randomUUID(),
      role: "tenant_admin",
      permissions: ["admin:manage"],
    };
  }

  it("returns only the tenant's events with filters and cursor paging", async () => {
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    await seed(tenantA, "operations.incident.created");
    await seed(tenantA, "operations.incident.updated");
    await seed(tenantA, "operations.resource.created");
    await seed(tenantB, "operations.incident.created");

    const page1 = await listAuditEvents(pool, contextFor(tenantA), { limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await listAuditEvents(pool, contextFor(tenantA), {
      limit: 2,
      cursor: page1.nextCursor!,
    });
    expect(page2.items).toHaveLength(1);
    expect(
      new Set([...page1.items, ...page2.items].map((item) => item.id)).size,
    ).toBe(3);

    const filtered = await listAuditEvents(pool, contextFor(tenantA), {
      limit: 10,
      eventType: "operations.incident.created",
    });
    expect(filtered.items).toHaveLength(1);

    const otherTenant = await listAuditEvents(pool, contextFor(tenantB), {
      limit: 10,
    });
    expect(otherTenant.items).toHaveLength(1);
  });
});
