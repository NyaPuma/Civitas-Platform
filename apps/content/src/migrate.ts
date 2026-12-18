import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations } from "@civitas/db";
import { requireEnv } from "@civitas/service-kit";

const migrationsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "migrations",
);
const applied = await runMigrations({
  connectionString: requireEnv("CONTENT_MIGRATION_URL"),
  migrationsDir,
  log: (message) => console.log(`content: ${message}`),
});
console.log(`content: ${applied} migration(s) applied`);
