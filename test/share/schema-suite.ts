import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comments, resumeVersions, reviews, shareLinks } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { createWorld, type World } from "../support/world.ts";

/** Constraints of the share tables (task 13.1). Shared by PGlite and real Postgres. */
export function defineShareSchemaSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`share tables (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;
    let n = 0;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "shareschema");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const hash = () => (n += 1).toString(16).padStart(64, "0");
    const link = (ownerId: string, resumeVersionId: string, extra = {}) =>
      handle.db
        .insert(shareLinks)
        .values({
          ownerId,
          resumeVersionId,
          tokenHash: hash(),
          label: "Review",
          expiresAt: new Date(Date.now() + 86_400_000),
          ...extra,
        })
        .returning({ id: shareLinks.id });

    /** Drizzle wraps the driver error, so the reason is in the cause chain. */
    const why = async (promise: Promise<unknown>) => {
      const error = await promise.then(
        () => null,
        (e: unknown) => e,
      );
      const parts: string[] = [];
      for (let e = error; e instanceof Error; e = e.cause) parts.push(e.message);
      return parts.join(" | ");
    };

    it("refuses a link to a draft, and a link that is moved to a draft", async () => {
      const s = await world.scene();
      const draft = await world.draftResume(s);
      expect(await why(link(s.ownerId, draft))).toMatch(/needs a frozen resume/);

      const frozen = await world.frozenResume(s);
      const [row] = await link(s.ownerId, frozen);
      expect(
        await why(
          handle.db
            .update(shareLinks)
            .set({ resumeVersionId: draft })
            .where(eq(shareLinks.id, row?.id ?? "")),
        ),
      ).toMatch(/needs a frozen resume/);
    });

    it("refuses a link to another owner's version", async () => {
      const a = await world.scene();
      const b = await world.scene();
      const frozen = await world.frozenResume(a);
      expect(await why(link(b.ownerId, frozen))).toMatch(/needs a frozen resume/);
    });

    it("keeps one link per token hash and refuses a value that is not a sha256", async () => {
      const s = await world.scene();
      const frozen = await world.frozenResume(s);
      const tokenHash = hash();
      await link(s.ownerId, frozen, { tokenHash });
      expect(await why(link(s.ownerId, frozen, { tokenHash }))).toMatch(/unique|duplicate/i);
      expect(await why(link(s.ownerId, frozen, { tokenHash: "the-token-itself" }))).toMatch(
        /share_links_token_hash_check/,
      );
    });

    it("needs a link and a name on a human review, and limits comment text", async () => {
      const s = await world.scene();
      const frozen = await world.frozenResume(s);
      const [row] = await link(s.ownerId, frozen);
      const human = {
        ownerId: s.ownerId,
        resumeVersionId: frozen,
        type: "human" as const,
        summary: "",
        items: [],
        shareLinkId: row?.id ?? "",
        reviewerName: "Dewi",
      };
      for (const broken of [
        { shareLinkId: null },
        { reviewerName: null },
        { reviewerName: "x".repeat(81) },
      ]) {
        expect(await why(handle.db.insert(reviews).values({ ...human, ...broken }))).toMatch(
          /reviews_human_check/,
        );
      }
      const [review] = await handle.db.insert(reviews).values(human).returning({ id: reviews.id });
      const comment = {
        ownerId: s.ownerId,
        reviewId: review?.id ?? "",
        section: "summary",
      };
      for (const text of ["", "x".repeat(2001)]) {
        expect(await why(handle.db.insert(comments).values({ ...comment, text }))).toMatch(
          /comments_text_check/,
        );
      }
      await handle.db.insert(comments).values({ ...comment, text: "x".repeat(2000) });

      expect(
        await why(handle.db.delete(shareLinks).where(eq(shareLinks.id, row?.id ?? ""))),
      ).toMatch(/foreign key/i);
      expect(
        await why(handle.db.delete(resumeVersions).where(eq(resumeVersions.id, frozen))),
      ).toMatch(/frozen/);
    });
  });
}
