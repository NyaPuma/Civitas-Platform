import pg from "pg";
import { hashPassword } from "@civitas/service-kit";

interface SeedTenant {
  slug: string;
  name: string;
  domain: string;
}

interface SeedUser {
  email: string;
  displayName: string;
  tenantSlug: string;
  role: "tenant_admin" | "operator" | "viewer";
  platformAdmin?: boolean;
}

const tenants: SeedTenant[] = [
  { slug: "riverton", name: "Riverton", domain: "riverton.localhost" },
  { slug: "northport", name: "Northport", domain: "northport.localhost" },
];

const users: SeedUser[] = [
  { email: "platform@civitas.test", displayName: "Platform Admin", tenantSlug: "riverton", role: "tenant_admin", platformAdmin: true },
  { email: "admin@riverton.test", displayName: "Riverton Admin", tenantSlug: "riverton", role: "tenant_admin" },
  { email: "ops@riverton.test", displayName: "Riverton Operator", tenantSlug: "riverton", role: "operator" },
  { email: "viewer@riverton.test", displayName: "Riverton Viewer", tenantSlug: "riverton", role: "viewer" },
  { email: "admin@northport.test", displayName: "Northport Admin", tenantSlug: "northport", role: "tenant_admin" },
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The seed script is a development fixture and must not run in production");
  }
  const connectionString = process.env.IDENTITY_DATABASE_URL;
  if (!connectionString) throw new Error("IDENTITY_DATABASE_URL is required");
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    throw new Error("SEED_ADMIN_PASSWORD is required for development fixtures");
  }
  const passwordHash = await hashPassword(password);

  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query("BEGIN");
    const tenantIds = new Map<string, string>();
    for (const tenant of tenants) {
      const result = await client.query<{ id: string }>(
        `INSERT INTO tenants (slug, name) VALUES ($1, $2)
         ON CONFLICT (slug) DO UPDATE SET name = excluded.name
         RETURNING id`,
        [tenant.slug, tenant.name],
      );
      const id = result.rows[0]?.id;
      if (!id) throw new Error(`Tenant upsert failed for ${tenant.slug}`);
      tenantIds.set(tenant.slug, id);
      await client.query(
        `INSERT INTO tenant_domains (domain, tenant_id, is_primary)
         VALUES ($1, $2, true)
         ON CONFLICT (domain) DO UPDATE SET tenant_id = excluded.tenant_id`,
        [tenant.domain, id],
      );
    }
    for (const user of users) {
      const tenantId = tenantIds.get(user.tenantSlug);
      if (!tenantId) throw new Error(`Unknown tenant ${user.tenantSlug}`);
      const result = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, display_name, is_platform_admin)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE
           SET password_hash = excluded.password_hash,
               display_name = excluded.display_name,
               is_platform_admin = excluded.is_platform_admin
         RETURNING id`,
        [user.email, passwordHash, user.displayName, user.platformAdmin ?? false],
      );
      const userId = result.rows[0]?.id;
      if (!userId) throw new Error(`User upsert failed for ${user.email}`);
      await client.query(
        `INSERT INTO memberships (tenant_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = excluded.role`,
        [tenantId, userId, user.role],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }

  console.log("Development fixtures seeded.");
  console.log(`Password for every seeded user: ${password}`);
  for (const user of users) {
    console.log(`- ${user.email} (${user.role}, tenant ${user.tenantSlug})`);
  }
  for (const tenant of tenants) {
    console.log(`- tenant ${tenant.slug}: http://${tenant.domain}:3000`);
  }
}

await main();
