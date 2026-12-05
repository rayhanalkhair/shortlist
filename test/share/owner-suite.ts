import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getLatestReview } from "../../src/features/reviews/service.ts";
import { GuestReview } from "../../src/features/share/schema.ts";
import {
  createShareLink,
  getSharedResume,
  listHumanReviews,
  listShareableVersions,
  listShareLinks,
  revokeShareLink,
  submitReview,
} from "../../src/features/share/service.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { code, createWorld, must, type World } from "../support/world.ts";

/** The owner's side of share links (task 13.5). Shared by PGlite and real Postgres. */
export function defineShareOwnerSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`share links, owner side (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "shareowner");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const shared = async (linkLabel = "Review by Dewi") => {
      const s = await world.scene();
      const versionId = await world.frozenResume(s);
      const link = must(
        await createShareLink(handle.db, s.ownerId, {
          versionId,
          label: linkLabel,
          showContact: false,
        }),
      );
      must(
        await submitReview(
          handle.db,
          link.token,
          GuestReview.parse({
            name: "Dewi",
            comments: [
              { section: "summary", text: "Shorter." },
              { section: "general", text: "Good." },
            ],
          }),
        ),
      );
      return { ...s, versionId, ...link };
    };

    it("lists a link with its counts and no token or hash", async () => {
      const s = await shared();
      const links = await listShareLinks(handle.db, s.ownerId, { versionId: s.versionId });
      expect(links).toMatchObject([
        {
          id: s.id,
          label: "Review by Dewi",
          status: "active",
          showContact: false,
          version: 1,
          jobTitle: "Frontend Engineer",
          reviews: 1,
          comments: 2,
        },
      ]);
      expect(JSON.stringify(links)).not.toMatch(/token/i);
      const later = new Date(Date.now() + 15 * 86_400_000);
      expect((await listShareLinks(handle.db, s.ownerId, {}, later))[0]?.status).toBe("expired");
    });

    it("revokes only the owner's own link, once, and the link stops working", async () => {
      const s = await shared();
      const other = await world.scene();
      expect(code(await revokeShareLink(handle.db, other.ownerId, s.id))).toBe("not_found");
      expect(await getSharedResume(handle.db, s.token)).not.toBeNull();
      must(await revokeShareLink(handle.db, s.ownerId, s.id));
      expect(await getSharedResume(handle.db, s.token)).toBeNull();
      expect((await listShareLinks(handle.db, s.ownerId))[0]?.status).toBe("revoked");
      expect(code(await revokeShareLink(handle.db, s.ownerId, s.id))).toBe("not_found");
    });

    it("keeps human reviews apart from the AI critic and from other owners", async () => {
      const s = await shared();
      expect(await getLatestReview(handle.db, s.ownerId, s.versionId)).toBeNull();
      expect(await listHumanReviews(handle.db, s.ownerId, s.versionId)).toMatchObject([
        {
          reviewerName: "Dewi",
          linkLabel: "Review by Dewi",
          comments: [
            { section: "general", text: "Good." },
            { section: "summary", text: "Shorter." },
          ],
        },
      ]);
      const other = await world.scene();
      expect(await listHumanReviews(handle.db, other.ownerId, s.versionId)).toEqual([]);
      expect(await listShareLinks(handle.db, other.ownerId)).toEqual([]);
    });

    it("offers only the owner's frozen versions for sharing", async () => {
      const s = await world.scene();
      await world.draftResume(s);
      expect(await listShareableVersions(handle.db, s.ownerId)).toEqual([]);
      const frozen = await world.frozenResume(s);
      expect(await listShareableVersions(handle.db, s.ownerId)).toMatchObject([
        { id: frozen, jobTitle: "Frontend Engineer" },
      ]);
    });
  });
}
