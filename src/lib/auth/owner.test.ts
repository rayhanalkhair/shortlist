import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createOwnerGuard, type SessionLike } from "./owner";

const OWNER = "owner@example.test";

function guardFor(session: SessionLike | null) {
  return createOwnerGuard({
    getSession: () => Promise.resolve(session),
    getOwnerEmail: () => OWNER,
  });
}

const ownerSession: SessionLike = { user: { id: "u-owner", email: OWNER } };
const otherSession: SessionLike = { user: { id: "u-other", email: "someone@example.test" } };

describe("requireOwner", () => {
  it("returns unauthorized with no session", async () => {
    const result = await guardFor(null).requireOwner();
    expect(result).toEqual({
      ok: false,
      error: { code: "unauthorized", message: "Sign in to continue." },
    });
  });

  it("returns forbidden for a signed-in user who is not the owner", async () => {
    const result = await guardFor(otherSession).requireOwner();
    expect(result).toMatchObject({ ok: false, error: { code: "forbidden" } });
  });

  it("returns the owner id for the owner", async () => {
    const result = await guardFor(ownerSession).requireOwner();
    expect(result).toEqual({ ok: true, data: { ownerId: "u-owner", email: OWNER } });
  });

  it("matches the owner email case-insensitively and ignores surrounding spaces", async () => {
    const session: SessionLike = { user: { id: "u1", email: "  Owner@Example.TEST " } };
    expect((await guardFor(session).requireOwner()).ok).toBe(true);
  });

  it("treats an empty owner email as forbidden for everyone", async () => {
    const guard = createOwnerGuard({
      getSession: () => Promise.resolve({ user: { id: "u1", email: "" } }),
      getOwnerEmail: () => "",
    });
    expect(await guard.requireOwner()).toMatchObject({ ok: false, error: { code: "forbidden" } });
  });
});

describe("ownerAction", () => {
  const schema = z.object({ n: z.number() });

  it("does not run the handler and does not validate input when signed out", async () => {
    const handler = vi.fn();
    const action = guardFor(null).ownerAction(schema, handler);
    const result = await action({ garbage: true });
    expect(result).toMatchObject({ ok: false, error: { code: "unauthorized" } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns forbidden for a non-owner and does not run the handler", async () => {
    const handler = vi.fn();
    const result = await guardFor(otherSession).ownerAction(schema, handler)({ n: 1 });
    expect(result).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns validation for bad input from the owner and does not run the handler", async () => {
    const handler = vi.fn();
    const result = await guardFor(ownerSession).ownerAction(schema, handler)({ n: "x" });
    expect(result).toMatchObject({ ok: false, error: { code: "validation" } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("runs the handler with the owner id and parsed input", async () => {
    const action = guardFor(ownerSession).ownerAction(schema, (ctx, input) =>
      Promise.resolve({ ok: true as const, data: { ownerId: ctx.ownerId, doubled: input.n * 2 } }),
    );
    expect(await action({ n: 4 })).toEqual({ ok: true, data: { ownerId: "u-owner", doubled: 8 } });
  });

  it("lets a handler failure result through unchanged", async () => {
    const action = guardFor(ownerSession).ownerAction(schema, () =>
      Promise.resolve({
        ok: false as const,
        error: { code: "conflict" as const, message: "taken" },
      }),
    );
    expect(await action({ n: 1 })).toEqual({
      ok: false,
      error: { code: "conflict", message: "taken" },
    });
  });

  it("rethrows a bug in the handler instead of hiding it", async () => {
    const action = guardFor(ownerSession).ownerAction(schema, () => {
      throw new Error("boom");
    });
    await expect(action({ n: 1 })).rejects.toThrow("boom");
  });
});

describe("withOwner", () => {
  const req = new Request("http://localhost/api/x");

  it("answers 401 with no session and does not call the handler", async () => {
    const handler = vi.fn();
    const res = await guardFor(null).withOwner(handler)(req);
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "unauthorized" } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("answers 403 for a non-owner and does not call the handler", async () => {
    const handler = vi.fn();
    const res = await guardFor(otherSession).withOwner(handler)(req);
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it("calls the handler with the owner id for the owner", async () => {
    const handler = vi.fn((_req: Request, ctx: { ownerId: string }) =>
      Promise.resolve(Response.json({ ownerId: ctx.ownerId })),
    );
    const res = await guardFor(ownerSession).withOwner(handler)(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ownerId: "u-owner" });
  });

  it("sends no-store so an auth answer is never cached", async () => {
    const res = await guardFor(null).withOwner(vi.fn())(req);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
