/**
 * Throwaway Postgres for E2E runs and local screenshots, no Docker: an in-memory PGlite with the real
 * migrations and the seeded owner, served over the Postgres protocol so the app's `pg` pool can
 * connect to it. Playwright starts it (playwright.config.ts); everything is lost when it stops.
 *
 * Test-only values: the owner here exists only inside this process.
 */
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createAuth } from "../src/lib/auth/server.ts";
import { seedOwner } from "../src/lib/auth/seed.ts";
import { E2E } from "../e2e/env.ts";

const client = new PGlite();
const db = drizzle({ client });
await migrate(db, { migrationsFolder: join(process.cwd(), "drizzle") });

const auth = createAuth({
  db,
  secret: E2E.env.BETTER_AUTH_SECRET,
  baseURL: E2E.env.BETTER_AUTH_URL,
  ownerEmail: E2E.ownerEmail,
});
await seedOwner(auth, { email: E2E.ownerEmail, password: E2E.ownerPassword, name: "Owner" });

const server = new PGLiteSocketServer({
  db: client,
  port: E2E.dbPort,
  host: "127.0.0.1",
  maxConnections: 10,
});
await server.start();
console.log(`e2e database ready on 127.0.0.1:${String(E2E.dbPort)}`);

const stop = async () => {
  await server.stop();
  await client.close();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
