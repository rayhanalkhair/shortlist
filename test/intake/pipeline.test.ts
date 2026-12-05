import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGmailSource, GMAIL_SCOPE } from "../../src/features/intake/email/gmail.ts";
import { retryEmails } from "../../src/features/intake/email/retry.ts";
import { syncMailbox } from "../../src/features/intake/email/sync.ts";
import { createAiClient } from "../../src/lib/ai/client.ts";
import { aiCalls, inboundEmails, jobLeads, user } from "../../src/lib/db/schema/index.ts";
import { createPgliteDb, type TestDbHandle } from "../db/harness.ts";

/**
 * The whole path: Gmail over mocked HTTP, ingest, the real AI client with its quota guard (fake
 * provider), leads. Synthetic mail; neither Gmail nor Groq was ever reached.
 */
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const HTML = `<p><a href="https://jobs.example.test/1?trk=x">Frontend Engineer</a> Acme</p>`;

const server = setupServer(
  http.post("https://oauth2.googleapis.com/token", () =>
    HttpResponse.json({ access_token: "a", scope: GMAIL_SCOPE }),
  ),
  http.get(`${API}/labels`, () =>
    HttpResponse.json({ labels: [{ id: "L1", name: "job-alerts" }] }),
  ),
  http.get(`${API}/messages`, () => HttpResponse.json({ messages: [{ id: "m1" }] })),
  http.get(`${API}/messages/m1`, () =>
    HttpResponse.json({
      id: "m1",
      internalDate: "1767225600000",
      payload: {
        mimeType: "text/html",
        headers: [
          { name: "From", value: "Alerts <jobs@glints.com>" },
          { name: "Subject", value: "New jobs" },
          {
            name: "Authentication-Results",
            value: "mx.google.com; dmarc=pass header.from=glints.com",
          },
        ],
        body: { size: HTML.length, data: Buffer.from(HTML).toString("base64url") },
      },
    }),
  ),
);

let handle: TestDbHandle;
beforeAll(async () => {
  server.listen({ onUnhandledFrame: "error" });
  handle = await createPgliteDb();
}, 120_000);
afterAll(async () => {
  server.close();
  await handle.close();
});

describe("mail to lead", () => {
  it("reads the label, extracts through the guarded AI client, and does nothing twice", async () => {
    const [owner] = await handle.db
      .insert(user)
      .values({ name: "T", email: "pipeline@example.test" })
      .returning({ id: user.id });
    if (!owner) throw new Error("no owner");
    const source = createGmailSource({
      clientId: "c",
      clientSecret: "s",
      refreshToken: "r",
      label: "job-alerts",
    });
    const ai = createAiClient({ db: handle.db, provider: "fake" });

    expect(await syncMailbox(handle.db, owner.id, source)).toEqual({
      ok: true,
      data: { received: 1, ignored: 0, failed: 0 },
    });
    expect(await retryEmails(handle.db, ai, owner.id)).toMatchObject({ extracted: 1 });
    expect(await handle.db.select().from(jobLeads)).toMatchObject([
      {
        source: "email_glints",
        title: "Frontend Engineer",
        url: "https://jobs.example.test/1?trk=x",
      },
    ]);
    const [email] = await handle.db.select().from(inboundEmails);
    const [call] = await handle.db.select().from(aiCalls);
    expect(email).toMatchObject({ status: "extracted", text: null, aiCallId: call?.id });
    expect(call).toMatchObject({ feature: "lead_extract", status: "ok", targetId: email?.id });

    expect(await syncMailbox(handle.db, owner.id, source)).toMatchObject({
      data: { received: 0 },
    });
    expect(await retryEmails(handle.db, ai, owner.id)).toMatchObject({ extracted: 0 });
  });
});
