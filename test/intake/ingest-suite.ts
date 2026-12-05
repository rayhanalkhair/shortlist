import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GmailError, type MailSource } from "../../src/features/intake/email/gmail.ts";
import { ingestEmail, type IncomingMail } from "../../src/features/intake/email/ingest.ts";
import { SYNC_MAX, syncMailbox } from "../../src/features/intake/email/sync.ts";
import { inboundEmails, user } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";

/** Synthetic mail only; no real alert samples were available. */
export const mail = (over: Partial<IncomingMail> = {}): IncomingMail => ({
  messageId: "m1",
  from: "jobs@linkedin.com",
  envelopeFrom: "bounce@linkedin.com",
  senderVerified: true,
  subject: "New jobs",
  receivedAt: new Date("2026-01-01T00:00:00Z"),
  text: "Engineer at Acme https://jobs.example.test/1",
  html: null,
  ...over,
});

export function defineIngestSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`mail ingest (${label})`, () => {
    let handle: TestDbHandle;
    let n = 0;
    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const newOwner = async () => {
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email: `ingest${String(++n)}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };
    const rows = (owner: string) =>
      handle.db.select().from(inboundEmails).where(eq(inboundEmails.ownerId, owner));

    it("stores a verified mail once, with its links taken out", async () => {
      const owner = await newOwner();
      expect(await ingestEmail(handle.db, owner, mail())).toBe("received");
      expect(await ingestEmail(handle.db, owner, mail())).toBe("duplicate");
      const [row, ...rest] = await rows(owner);
      expect(rest).toHaveLength(0);
      expect(row).toMatchObject({
        source: "email_linkedin",
        envelopeFrom: "bounce@linkedin.com",
        senderVerified: true,
        links: ["https://jobs.example.test/1"],
        status: "received",
      });
      expect(row?.text).toContain("[l1]");
    });

    it("records an unverified, oversize, empty or linkless mail without its text", async () => {
      const owner = await newOwner();
      const cases: Partial<IncomingMail>[] = [
        { senderVerified: false },
        { text: `https://jobs.example.test/1 ${"x".repeat(600_000)}` },
        { text: null },
        { text: "No links here." },
      ];
      for (const [i, over] of cases.entries()) {
        const out = await ingestEmail(handle.db, owner, mail({ ...over, messageId: String(i) }));
        expect(out).toBe("ignored");
      }
      for (const row of await rows(owner)) {
        expect(row).toMatchObject({ status: "ignored", text: null, links: null });
      }
    });

    it("never reads a verified sender that is not a known job site", async () => {
      const owner = await newOwner();
      const senders = ["anyone@gmail.com", "jobs@notlinkedin.com", "a@linkedin.com.evil.test"];
      for (const [i, from] of senders.entries()) {
        const out = await ingestEmail(handle.db, owner, mail({ from, messageId: String(i) }));
        expect(out, from).toBe("ignored");
      }
      for (const row of await rows(owner)) expect(row.text).toBeNull();
    });

    it("records a message that will never read, and retries one that might", async () => {
      const owner = await newOwner();
      const source: MailSource = {
        list: () => Promise.resolve(["big", "odd", "busy"]),
        get: (id) =>
          Promise.reject(
            new GmailError(
              id === "big" ? "too_large" : id === "odd" ? "bad_response" : "request",
              "no",
            ),
          ),
      };
      await syncMailbox(handle.db, owner, source);
      const stored = await rows(owner);
      expect(stored.map((r) => r.messageId).sort()).toEqual(["big", "odd"]);
      for (const row of stored) expect(row).toMatchObject({ status: "ignored", text: null });
    });

    it("strips NUL, which Postgres cannot store", async () => {
      const owner = await newOwner();
      await ingestEmail(handle.db, owner, mail({ subject: `a${String.fromCharCode(0)}b` }));
      expect((await rows(owner))[0]?.subject).toBe("ab");
    });

    const fakeSource = (ids: string[], broken: string[] = []) => {
      const fetched: string[] = [];
      const source: MailSource = {
        list: () => Promise.resolve(ids),
        get: (id) => {
          fetched.push(id);
          return broken.includes(id)
            ? Promise.reject(new GmailError("request", "no"))
            : Promise.resolve(mail({ messageId: id }));
        },
      };
      return { source, fetched };
    };

    it("fetches only new messages, oldest first, and goes past a broken one", async () => {
      const owner = await newOwner();
      await ingestEmail(handle.db, owner, mail({ messageId: "old" }));
      const { source, fetched } = fakeSource(["new2", "new1", "old"], ["new1"]);
      const result = await syncMailbox(handle.db, owner, source);
      expect(fetched).toEqual(["new1", "new2"]);
      expect(result).toEqual({ ok: true, data: { received: 1, ignored: 0, failed: 1 } });
    });

    it("reads at most one batch per run", async () => {
      const owner = await newOwner();
      const ids = Array.from({ length: SYNC_MAX + 5 }, (_, i) => `id${String(i)}`);
      const { source, fetched } = fakeSource(ids);
      await syncMailbox(handle.db, owner, source);
      expect(fetched).toHaveLength(SYNC_MAX);
    });

    it("reports a mailbox it cannot list", async () => {
      const owner = await newOwner();
      const source: MailSource = {
        list: () => Promise.reject(new GmailError("auth", "Gmail refused the request (400).")),
        get: () => Promise.reject(new Error("unused")),
      };
      expect(await syncMailbox(handle.db, owner, source)).toMatchObject({
        ok: false,
        error: { code: "upstream" },
      });
    });
  });
}
