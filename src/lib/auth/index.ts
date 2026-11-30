import "server-only";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { createAuth, type Auth } from "./server";

let cached: Auth | undefined;

/** Built on first use, so importing this module never needs env (builds, tests, tooling). */
export function getAuth(): Auth {
  cached ??= createAuth({
    db: getDb(),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    ownerEmail: env.OWNER_EMAIL,
  });
  return cached;
}
