import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GuestReview } from "../../src/features/share/schema.ts";
import {
  createShareLink,
  listHumanReviews,
  submitReview,
} from "../../src/features/share/service.ts";
import { comments, reviews, shareLinks } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

/** Guest review submission (task 13.4). Shared by PGlite and real Postgres. */
export function defineShareSubmitSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`guest reviews (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "submit");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const shared = async () => {
      const s = await world.scene();
      const versionId = await world.frozenResume(s);
      const link = must(
        await createShareLink(handle.db, s.ownerId, {
          versionId,
          label: "x",
          showContact: false,
        }),
      );
      return { ...s, versionId, ...link };
    };

    const review = (count = 1) =>
      GuestReview.parse({
        name: "Dewi",
        comments: Array.from({ length: count }, (_, i) => ({
          section: "summary",
          text: `Point ${String(i + 1)}`,
        })),
      });
    /** Each call lands in its own rate window, so only the caps are under test. */
    const spaced = (n: number) => new Date(Date.now() + n * 11 * 60_000);

    const stored = async (linkId: string) => ({
      reviews: await handle.db.select().from(reviews).where(eq(reviews.shareLinkId, linkId)),
      comments: await handle.db
        .select({ text: comments.text })
        .from(comments)
        .innerJoin(reviews, eq(reviews.id, comments.reviewId))
        .where(eq(reviews.shareLinkId, linkId)),
    });

    it("stores a human review on the link's version, owned by the link's owner", async () => {
      const s = await shared();
      must(await submitReview(handle.db, s.token, review(2)));
      const now = await stored(s.id);
      expect(now.reviews).toMatchObject([
        {
          type: "human",
          reviewerName: "Dewi",
          ownerId: s.ownerId,
          resumeVersionId: s.versionId,
          score: null,
          items: [],
          aiCallId: null,
        },
      ]);
      expect(now.comments.map((c) => c.text).sort()).toEqual(["Point 1", "Point 2"]);
    });

    it("gives the owner comments back in the order the reviewer wrote them", async () => {
      const s = await shared();
      must(await submitReview(handle.db, s.token, review(12)));
      const [first] = await listHumanReviews(handle.db, s.ownerId, s.versionId);
      expect(first?.comments.map((c) => c.text)).toEqual(
        Array.from({ length: 12 }, (_, i) => `Point ${String(i + 1)}`),
      );
    });

    it("drops text direction overrides, which could disguise a name", () => {
      const parsed = GuestReview.parse({
        name: "De\u202Ewi\u2066",
        comments: [{ section: "general", text: "a\u202Bb\u2069" }],
      });
      expect(parsed).toEqual({ name: "Dewi", comments: [{ section: "general", text: "ab" }] });
    });

    it("takes at most 3 reviews a link", async () => {
      const s = await shared();
      for (const n of [0, 1, 2]) must(await submitReview(handle.db, s.token, review(), spaced(n)));
      expect(code(await submitReview(handle.db, s.token, review(), spaced(3)))).toBe("limit");
      expect((await stored(s.id)).reviews).toHaveLength(3);
    });

    it("takes at most 50 comments a link, and writes nothing of a review that goes over", async () => {
      const s = await shared();
      must(await submitReview(handle.db, s.token, review(49), spaced(0)));
      expect(code(await submitReview(handle.db, s.token, review(2), spaced(1)))).toBe("limit");
      expect((await stored(s.id)).reviews).toHaveLength(1);
      must(await submitReview(handle.db, s.token, review(1), spaced(2)));
      expect((await stored(s.id)).comments).toHaveLength(50);
      expect(code(await submitReview(handle.db, s.token, review(1), spaced(3)))).toBe("limit");
    });

    it("holds the caps when submissions arrive together", async () => {
      const s = await shared();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => submitReview(handle.db, s.token, review())),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(3);
      expect((await stored(s.id)).reviews).toHaveLength(3);
    });

    it("limits attempts per link to 5 in 10 minutes, counted in the database", async () => {
      const s = await shared();
      const bad = GuestReview.parse({
        name: "Dewi",
        comments: [{ section: "certification", text: "There is no such section here." }],
      });
      const start = Date.now();
      const at = (minutes: number) => new Date(start + minutes * 60_000);
      for (let i = 0; i < 5; i += 1) {
        expect(code(await submitReview(handle.db, s.token, bad, at(i)))).toBe("validation");
      }
      expect(code(await submitReview(handle.db, s.token, review(), at(9)))).toBe("limit");
      expect((await stored(s.id)).reviews).toHaveLength(0);
      const [row] = await handle.db.select().from(shareLinks).where(eq(shareLinks.id, s.id));
      expect(row?.submitCount).toBe(5);
      must(await submitReview(handle.db, s.token, review(), at(11)));
    });

    it("refuses unknown, expired and revoked links the same way and writes nothing", async () => {
      const s = await shared();
      const gone = {
        ok: false,
        error: { code: "not_found", message: "This link is no longer available." },
      };
      expect(await submitReview(handle.db, "nonsense", review())).toEqual(gone);
      expect(await submitReview(handle.db, "A".repeat(43), review())).toEqual(gone);
      expect(
        await submitReview(handle.db, s.token, review(), new Date(Date.now() + 15 * 86_400_000)),
      ).toEqual(gone);
      await handle.db
        .update(shareLinks)
        .set({ revokedAt: new Date() })
        .where(eq(shareLinks.id, s.id));
      expect(await submitReview(handle.db, s.token, review())).toEqual(gone);
      expect((await stored(s.id)).reviews).toHaveLength(0);
    });

    it("cleans and bounds what a guest types", () => {
      const parsed = GuestReview.parse({
        name: "  De\u0000wi\u0007 ",
        comments: [{ section: "general", text: "one\r\ntwo\u0000" }],
      });
      expect(parsed).toEqual({
        name: "Dewi",
        comments: [{ section: "general", text: "one\ntwo" }],
      });
      const ok = { section: "general", text: "x" };
      for (const bad of [
        { name: "", comments: [ok] },
        { name: "\u0000 ", comments: [ok] },
        { name: "x".repeat(81), comments: [ok] },
        { name: "D", comments: [] },
        { name: "D", comments: Array.from({ length: 51 }, () => ok) },
        { name: "D", comments: [{ section: "general", text: "x".repeat(2001) }] },
        { name: "D", comments: [{ section: "salary", text: "x" }] },
      ]) {
        expect(GuestReview.safeParse(bad).success).toBe(false);
      }
      expect(
        GuestReview.safeParse({
          name: "x".repeat(80),
          comments: [{ ...ok, text: "x".repeat(2000) }],
        }).success,
      ).toBe(true);
    });
  });
}
