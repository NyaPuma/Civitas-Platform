import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

try {
  // fileURLToPath decodes the path: URL.pathname percent-encodes non-ASCII
  // workspace paths and silently fails to find .env.
  loadEnvFile(fileURLToPath(new URL("../../.env", import.meta.url)));
} catch {
  // CI provides the environment directly.
}

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://riverton.localhost:3000",
    headless: true,
    viewport: { width: 1366, height: 900 },
    trace: "retain-on-failure",
  },
});
