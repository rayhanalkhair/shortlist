import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createShareLink, getSharedResume } from "../../src/features/share/service.ts";
import { getVersion } from "../../src/features/resumes/service.ts";
import { shareLinks } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";
import { BULLET, code, createWorld, must, type World } from "../support/world.ts";

/** The token service and the public payload (task 13.2). Shared by PGlite and real Postgres. */
export function defineShareServiceSuite(
  label: string,
  setup: () => Promise<TestDbHandle>,
  skip = false,
) {
  describe.skipIf(skip)(`share links (${label})`, () => {
    let handle: TestDbHandle;
    let world: World;

    beforeAll(async () => {
      handle = await setup();
      world = createWorld(() => handle.db, "share");
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const shared = async (showContact = false) => {
      const s = await world.scene();
      const versionId = await world.frozenResume(s);
      const link = must(
        await createShareLink(handle.db, s.ownerId, {
          versionId,
          label: "SECRET-LABEL",
          showContact,
        }),
      );
      return { ...s, versionId, ...link };
    };

    it("stores only the hash of a 32 byte token and expires it in 14 days", async () => {
      const s = await shared();
      expect(s.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(s.token, "base64url")).toHaveLength(32);
      const [row] = await handle.db.select().from(shareLinks).where(eq(shareLinks.id, s.id));
      expect(row?.tokenHash).toBe(createHash("sha256").update(s.token).digest("hex"));
      expect(JSON.stringify(row)).not.toContain(s.token);
      expect((row?.expiresAt.getTime() ?? 0) - (row?.createdAt.getTime() ?? 0)).toBe(
        14 * 86_400_000,
      );
    });

    it("refuses a draft and another owner's version", async () => {
      const s = await world.scene();
      const draft = await world.draftResume(s);
      const input = { label: "x", showContact: false };
      expect(
        code(await createShareLink(handle.db, s.ownerId, { ...input, versionId: draft })),
      ).toBe("conflict");
      const other = await world.scene();
      const frozen = await world.frozenResume(s);
      expect(
        code(await createShareLink(handle.db, other.ownerId, { ...input, versionId: frozen })),
      ).toBe("not_found");
    });

    it("shows the version and nothing else, with contact details left out", async () => {
      const s = await shared();
      const view = await getSharedResume(handle.db, s.token);
      const doc = (await getVersion(handle.db, s.ownerId, s.versionId))?.doc;
      expect(view).toEqual({
        open: true,
        resume: {
          header: { fullName: "Ana Putri", headline: null, contact: null },
          summary: doc?.summary,
          sections: doc?.sections.map((section) => ({
            kind: section.kind,
            items: section.items.map((i) => ({
              title: i.title,
              org: i.org,
              location: i.location,
              startDate: i.startDate,
              endDate: i.endDate,
              isCurrent: i.isCurrent,
              bullets: i.bullets.map((b) => b.text),
            })),
          })),
          skills: doc?.skills,
        },
      });
      const text = JSON.stringify(view);
      expect(text).toContain(BULLET);
      for (const secret of [
        "ana.private@example.test",
        "812 0000",
        "SECRET-LABEL",
        "GraphQL is a plus",
        "sourceItemId",
        "sourceBulletIds",
        s.itemId,
        s.jobId,
        s.versionId,
        s.ownerId,
        s.id,
      ]) {
        expect(text, secret).not.toContain(secret);
      }
    });

    it("adds contact details only when the owner chose to", async () => {
      const s = await shared(true);
      const view = await getSharedResume(handle.db, s.token);
      expect(view?.resume.header.contact).toEqual({
        email: "ana.private@example.test",
        phone: "+62 812 0000",
        location: null,
        links: [],
      });
    });

    it("answers unknown, malformed, expired and revoked tokens the same way", async () => {
      const s = await shared();
      const later = (days: number) => new Date(Date.now() + days * 86_400_000);
      expect(await getSharedResume(handle.db, s.token, later(13))).not.toBeNull();
      expect(await getSharedResume(handle.db, s.token, later(15))).toBeNull();

      const unknown = s.token.startsWith("A") ? `B${s.token.slice(1)}` : `A${s.token.slice(1)}`;
      for (const token of [unknown, "", "short", `${s.token}x`, "%".repeat(43), "\0".repeat(43)]) {
        expect(await getSharedResume(handle.db, token), JSON.stringify(token)).toBeNull();
      }

      await handle.db
        .update(shareLinks)
        .set({ revokedAt: new Date() })
        .where(eq(shareLinks.id, s.id));
      expect(await getSharedResume(handle.db, s.token)).toBeNull();
    });
  });
}
