import { describe, expect, it, vi } from "vitest";
import { guestAction } from "@/features/share/guest-action";
import { GuestReview } from "@/features/share/schema";
import { ok } from "@/lib/result";

describe("guestAction", () => {
  const good = { name: "Dewi", comments: [{ section: "general", text: "Good." }] };

  it("never runs the handler on input of the wrong shape", async () => {
    const handler = vi.fn(() => Promise.resolve(ok(null)));
    const action = guestAction(GuestReview, handler);
    for (const raw of [
      undefined,
      "text",
      { ...good, name: 1 },
      { ...good, name: "x".repeat(10_000) },
      { ...good, comments: [] },
      { ...good, comments: Array.from({ length: 51 }, () => good.comments[0]) },
      { ...good, comments: [{ section: "salary", text: "a" }] },
    ]) {
      expect(await action(raw)).toMatchObject({ ok: false, error: { code: "validation" } });
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("hands the handler only the parsed fields", async () => {
    const handler = vi.fn(() => Promise.resolve(ok(null)));
    await guestAction(GuestReview, handler)({ ...good, ownerId: "someone else" });
    expect(handler).toHaveBeenCalledWith(good);
  });
});
