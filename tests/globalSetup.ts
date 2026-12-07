import { execFileSync } from "node:child_process";

import { loadEnv } from "vite";

// Brings the test database to the current schema once per run.
export default function setup(): void {
  const env = loadEnv("test", process.cwd(), "");
  const url = process.env.TEST_DATABASE_URL ?? env.TEST_DATABASE_URL;
  if (!url) return;
  assertTestDatabase(url);
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}

export function assertTestDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(
      `TEST_DATABASE_URL must name a database ending with "_test" (got "${name}")`,
    );
  }
}
