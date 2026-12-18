import { existsSync } from "node:fs";
import path from "node:path";

/** Loads the repository .env for tests run from a workspace directory. */
export function loadRootEnv(): void {
  const rootEnv = path.resolve(import.meta.dirname, "../../../.env");
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
}
