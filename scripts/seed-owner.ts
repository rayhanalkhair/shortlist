/**
 * Creates the single owner account. Run once per database:
 *   OWNER_PASSWORD='<at least 12 characters>' pnpm seed:owner
 * Reads DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL and OWNER_EMAIL from the environment or
 * .env.local. The password comes only from OWNER_PASSWORD (not a CLI argument, so it stays out of
 * shell history) and is never printed. Safe to re-run: it never overwrites an existing account.
 */
import { createAuth } from "../src/lib/auth/server.ts";
import { seedOwner } from "../src/lib/auth/seed.ts";
import { createDb } from "../src/lib/db/client.ts";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is not set.`);
    process.exit(2);
  }
  return value;
}

const email = required("OWNER_EMAIL");
const password = required("OWNER_PASSWORD");
const { db, pool } = createDb(required("DATABASE_URL"));

try {
  const auth = createAuth({
    db,
    secret: required("BETTER_AUTH_SECRET"),
    baseURL: required("BETTER_AUTH_URL"),
    ownerEmail: email,
  });
  const { created } = await seedOwner(auth, { email, password, name: "Owner" });
  console.log(
    created
      ? `Created the owner account for ${email}.`
      : `Owner ${email} already exists; nothing changed.`,
  );
} finally {
  await pool.end();
}
