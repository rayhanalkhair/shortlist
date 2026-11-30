import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "../../src/lib/auth/server.ts";
import { seedOwner } from "../../src/lib/auth/seed.ts";
import { createOwnerGuard } from "../../src/lib/auth/owner.ts";
import { account, rateLimit, user } from "../../src/lib/db/schema/index.ts";
import { createPgliteDb, type TestDbHandle } from "../db/harness.ts";

const BASE = "http://localhost:3000";
const OWNER = "owner@example.test";
const PASSWORD = "correct horse battery staple 42";

let handle: TestDbHandle;
let auth: ReturnType<typeof createAuth>;

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE, ...headers },
      body: JSON.stringify(body),
    }),
  );

const signIn = (email: string, password: string, ip = "203.0.113.10") =>
  post("/sign-in/email", { email, password }, { "x-forwarded-for": ip });

const userCount = async () => (await handle.db.select({ id: user.id }).from(user)).length;

beforeAll(async () => {
  handle = await createPgliteDb();
  auth = createAuth({
    db: handle.db,
    secret: "test-secret-test-secret-test-secret-123",
    baseURL: BASE,
    ownerEmail: OWNER,
  });
}, 120_000);

afterAll(async () => {
  await handle.close();
});

describe("sign-up is disabled", () => {
  it("rejects sign-up over HTTP and creates no user", async () => {
    const res = await post("/sign-up/email", {
      email: "attacker@example.test",
      password: "a-long-enough-password-1",
      name: "Attacker",
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(await userCount()).toBe(0);
  });

  it("rejects sign-up through the server API too", async () => {
    await expect(
      auth.api.signUpEmail({
        body: { email: OWNER, password: "a-long-enough-password-1", name: "Owner" },
      }),
    ).rejects.toThrow();
    expect(await userCount()).toBe(0);
  });
});

describe("seedOwner", () => {
  it("creates the owner with a hashed credential", async () => {
    const result = await seedOwner(auth, { email: OWNER, password: PASSWORD, name: "Owner" });
    expect(result).toEqual({ created: true });
    const rows = await handle.db.select().from(user).where(eq(user.email, OWNER));
    expect(rows).toHaveLength(1);
    const accounts = await handle.db
      .select()
      .from(account)
      .where(eq(account.userId, rows[0]?.id ?? ""));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.providerId).toBe("credential");
    expect(accounts[0]?.password).toBeTruthy();
    expect(accounts[0]?.password).not.toContain(PASSWORD);
  });

  it("is idempotent: a second run changes nothing", async () => {
    const before = await handle.db.select().from(account);
    expect(
      await seedOwner(auth, { email: OWNER, password: "another password 99", name: "Owner" }),
    ).toEqual({
      created: false,
    });
    expect(await userCount()).toBe(1);
    expect(await handle.db.select().from(account)).toEqual(before);
  });

  it("refuses to seed any email other than the configured owner", async () => {
    await expect(
      seedOwner(auth, { email: "someone@example.test", password: PASSWORD, name: "X" }),
    ).rejects.toThrow(/owner/i);
    expect(await userCount()).toBe(1);
  });

  it("rejects a short password", async () => {
    await expect(
      seedOwner(auth, { email: OWNER, password: "short", name: "Owner" }),
    ).rejects.toThrow(/password/i);
  });
});

describe("sign-in", () => {
  it("lets the seeded owner sign in and returns a session cookie", async () => {
    const res = await signIn(OWNER, PASSWORD);
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("session_token");
  });

  it("refuses a wrong password", async () => {
    expect((await signIn(OWNER, "not the password", "203.0.113.11")).status).toBe(401);
  });

  it("refuses an email that was never seeded", async () => {
    expect((await signIn("nobody@example.test", PASSWORD, "203.0.113.12")).status).toBe(401);
  });

  it("gives requireOwner the owner's id from the cookie", async () => {
    const res = await signIn(OWNER, PASSWORD, "203.0.113.13");
    const cookie = (res.headers.get("set-cookie") ?? "")
      .split(/,(?=\s*[\w.-]+=)/)
      .map((c) => c.split(";")[0]?.trim())
      .filter(Boolean)
      .join("; ");
    const guard = createOwnerGuard({
      getSession: () => auth.api.getSession({ headers: new Headers({ cookie }) }),
      getOwnerEmail: () => OWNER,
    });
    const result = await guard.requireOwner();
    const [row] = await handle.db.select({ id: user.id }).from(user).where(eq(user.email, OWNER));
    expect(result).toMatchObject({ ok: true, data: { ownerId: row?.id, email: OWNER } });
  });

  it("gives requireOwner nothing without a cookie", async () => {
    const guard = createOwnerGuard({
      getSession: () => auth.api.getSession({ headers: new Headers() }),
      getOwnerEmail: () => OWNER,
    });
    expect(await guard.requireOwner()).toMatchObject({
      ok: false,
      error: { code: "unauthorized" },
    });
  });
});

describe("defence in depth", () => {
  it("refuses to create any user other than the owner, even past the sign-up flag", async () => {
    const ctx = await auth.$context;
    await expect(
      ctx.internalAdapter.createUser(
        { email: "intruder@example.test", name: "Intruder" },
        { method: "email-password" },
      ),
    ).rejects.toThrow();
    expect(await userCount()).toBe(1);
  });
});

/**
 * These pin how Better Auth 1.7 keys the sign-in limiter, because the app's brute-force protection
 * depends on it. It trusts a single-value x-forwarded-for as the client address. That is only safe
 * where the host overwrites the header with the real client IP (Vercel documents that it does);
 * on any other host, set `advanced.ipAddress.trustedProxies` first. A Better Auth upgrade that
 * changes this behaviour must fail here, not in production.
 */
describe("rate limiting: how clients are keyed (deployment rule: Vercel only)", () => {
  it("keys on a single-value x-forwarded-for, so rotating the header would dodge the limit", async () => {
    const statuses: number[] = [];
    for (let i = 1; i <= 8; i += 1) {
      statuses.push((await signIn(OWNER, "wrong password", `192.0.2.${String(i)}`)).status);
    }
    expect(statuses.every((s) => s === 401)).toBe(true);
  });

  it("puts a multi-value x-forwarded-for into one shared bucket, which a proxy that appends to the header would exhaust for everyone", async () => {
    const shared = "1.1.1.1, 2.2.2.2";
    const statuses: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      statuses.push((await signIn(OWNER, "wrong password", shared)).status);
    }
    expect(statuses).toContain(429);
    // a request with its own single address is still judged on its own bucket
    expect((await signIn(OWNER, "wrong password", "192.0.2.200")).status).toBe(401);
  });
});

describe("rate limiting", () => {
  it("throttles repeated sign-in attempts from one address and stores the counter in the database", async () => {
    const ip = "198.51.100.77";
    const statuses: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      statuses.push((await signIn(OWNER, "wrong password again", ip)).status);
    }
    expect(statuses).toContain(429);
    expect(statuses.indexOf(429)).toBeLessThanOrEqual(6);
    const rows = await handle.db.select().from(rateLimit);
    expect(rows.length).toBeGreaterThan(0);
  });
});
