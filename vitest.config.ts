import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// Standalone test config — intentionally does NOT load the Remix vite plugin
// (vite.config.ts), so unit tests run in a plain Node environment without the
// app server/HMR machinery.
//
// Database tests (*.db.test.ts) run against a real Postgres named by
// TEST_DATABASE_URL (.env or the environment) and are skipped without it.
// They truncate tables, so the database name must end with "_test".
const env = loadEnv("test", process.cwd(), "");
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? env.TEST_DATABASE_URL ?? "";

export default defineConfig({
  test: {
    environment: "node",
    include: ["app/**/*.{test,spec}.{ts,tsx}", "tests/**/*.test.{ts,tsx}"],
    setupFiles: ["./tests/remixGlobals.ts"],
    globalSetup: ["tests/globalSetup.ts"],
    // Database tests share one database.
    fileParallelism: false,
    env: {
      TEST_DATABASE_URL: testDatabaseUrl,
      // db.server.ts reads DATABASE_URL: never let a test reach another one.
      DATABASE_URL: testDatabaseUrl || "postgresql://invalid.invalid/none_test",
      // Route modules import shopify.server, which refuses to load without
      // these; no test talks to Shopify.
      SHOPIFY_APP_URL: "https://app.invalid",
      SHOPIFY_API_KEY: "test-key",
      SHOPIFY_API_SECRET: "test-secret",
      SCOPES: "read_orders",
      BACKGROUND_JOBS: "off",
    },
  },
});
