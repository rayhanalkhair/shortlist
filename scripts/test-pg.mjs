// `pnpm test:pg`: run the DB suite against a real Postgres server.
// Without TEST_PG_URL it prints a loud warning and runs nothing (it does not pretend to pass).
import { spawnSync } from "node:child_process";

if (!process.env.TEST_PG_URL) {
  console.error(
    [
      "",
      "!! TEST_PG_URL is not set: the real-Postgres tests were NOT RUN.",
      "!! Start docker-compose.test.yml (or any Postgres you may CREATE DATABASE on), then:",
      "!!   TEST_PG_URL=postgres://postgres:postgres@localhost:5433/postgres pnpm test:pg",
      "",
    ].join("\n"),
  );
  process.exit(0);
}

const run = spawnSync(
  "pnpm",
  ["exec", "vitest", "run", "test/db/pg.test.ts", "test/ai/quota-pg.test.ts"],
  {
    stdio: "inherit",
    shell: true,
  },
);
process.exit(run.status ?? 1);
