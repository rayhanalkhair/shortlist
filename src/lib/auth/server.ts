import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { betterAuth } from "better-auth";
import { account, rateLimit, session, user, verification } from "@/lib/db/schema";

export const MIN_PASSWORD_LENGTH = 12;

type Db = Parameters<typeof drizzleAdapter>[0];

export interface AuthConfig {
  db: Db;
  secret: string;
  baseURL: string;
  /** The only account that may ever exist (D1). */
  ownerEmail: string;
}

const normalise = (email: string) => email.trim().toLowerCase();

/**
 * Better Auth for a single owner: email + password, sign-up disabled, throttling stored in the
 * database. Two independent layers keep strangers out: sign-up is off, and the user table refuses
 * any email but the owner's. `requireOwner` is the third (every action and route).
 */
export function createAuth({ db, secret, baseURL, ownerEmail }: AuthConfig) {
  return betterAuth({
    baseURL,
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification, rateLimit },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
    },
    // Ids are uuid columns (the spec uses uuid everywhere), so let Better Auth generate uuids.
    advanced: { database: { generateId: "uuid" } },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: { "/sign-in/email": { window: 60, max: 5 } },
    },
    databaseHooks: {
      user: {
        create: {
          before: (candidate) => {
            if (normalise(candidate.email) !== normalise(ownerEmail)) {
              throw new Error("Only the owner account can be created.");
            }
            return Promise.resolve({ data: candidate });
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
