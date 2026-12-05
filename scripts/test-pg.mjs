// `pnpm test:pg`: run the real-Postgres suites (DB constraints, frozen trigger, quota guard).
// Without TEST_PG_URL it prints a loud warning and runs nothing. Locally that exits 0 so a quick
// `pnpm test:pg` is not an error; when CI is set it exits 1, so a pipeline can never report green
// for tests that did not run.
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
  process.exit(process.env.CI ? 1 : 0);
}

// The filter matches every real-Postgres file (`pg.test.ts`, `*-pg.test.ts`), never the PGlite ones.
const run = spawnSync("pnpm", ["exec", "vitest", "run", "pg.test"], {
  stdio: "inherit",
  shell: true,
});
process.exit(run.status ?? 1);
