import { configDefaults, defineConfig } from "vitest/config";

// Unit and component tests only: Playwright owns apps/web/e2e.
export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: [...configDefaults.exclude, "e2e/**", "test-results/**"],
  },
});
