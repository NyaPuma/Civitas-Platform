import { configDefaults, defineConfig } from "vitest/config";

// Unit and component tests only: Playwright owns apps/web/e2e.
export default defineConfig({
  // Next sets `jsx: preserve` in tsconfig.json; the transformer must still compile TSX.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { tsconfigPaths: true },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: [...configDefaults.exclude, "e2e/**", "test-results/**"],
  },
});
