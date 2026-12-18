import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

export interface MigrationOptions {
  connectionString: string;
  migrationsDir: string;
  log?: (message: string) => void;
}

/**
 * Applies pending .sql migrations in filename order inside one transaction,
 * guarded by an advisory lock. Migration files must not use statements that
 * cannot run in a transaction (e.g. CREATE INDEX CONCURRENTLY).
 */
export async function runMigrations(options: MigrationOptions): Promise<number> {
  const log = options.log ?? (() => undefined);
  const client = new pg.Client({
    connectionString: options.connectionString,
    application_name: "civitas-migrations",
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      "civitas-migrations",
    ]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const entries = (await readdir(options.migrationsDir))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    const applied = new Set(
      (
        await client.query<{ name: string }>("SELECT name FROM schema_migrations")
      ).rows.map((row) => row.name),
    );
    let count = 0;
    for (const name of entries) {
      if (applied.has(name)) continue;
      const sql = await readFile(path.join(options.migrationsDir, name), "utf8");
      log(`applying ${name}`);
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [
        name,
      ]);
      count += 1;
    }
    await client.query("COMMIT");
    return count;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}
