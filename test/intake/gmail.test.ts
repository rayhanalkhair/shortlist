import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createGmailSource, GMAIL_SCOPE } from "../../src/features/intake/email/gmail.ts";

/** Gmail is mocked: there are no Google credentials. Shapes follow the REST reference, unverified. */
const TOKEN = "https://oauth2.googleapis.com/token";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const source = () =>
  createGmailSource({
    clientId: "id",
    clientSecret: "secret-value",
    refreshToken: "refresh-value",
    label: "job-alerts",
  });

const token = (scope: string = GMAIL_SCOPE) =>
  http.post(TOKEN, () => HttpResponse.json({ access_token: "access-value", scope }));

const labels = http.get(`${API}/labels`, () =>
  HttpResponse.json({ labels: [{ id: "Label_1", name: "job-alerts" }] }),
);

const headers = [
  { name: "From", value: "LinkedIn <jobs@linkedin.com>" },
  { name: "Subject", value: "New jobs" },
  { name: "Return-Path", value: "<bounce@linkedin.com>" },
  { name: "Authentication-Results", value: "mx.google.com; dmarc=pass header.from=linkedin.com" },
];

const message = (payload: object) =>
  http.get(`${API}/messages/abc123`, ({ request }) => {
    if (request.headers.get("authorization") !== "Bearer access-value") {
      return new HttpResponse(null, { status: 401 });
    }
    return HttpResponse.json({ id: "abc123", internalDate: "1767225600000", payload });
  });

describe("gmail source", () => {
  it("lists only the label, page by page, with the token it was granted", async () => {
    const seen: string[] = [];
    server.use(
      token(),
      labels,
      http.get(`${API}/messages`, ({ request }) => {
        const url = new URL(request.url);
        seen.push(url.searchParams.get("labelIds") ?? "");
        return url.searchParams.get("pageToken")
          ? HttpResponse.json({ messages: [{ id: "two" }] })
          : HttpResponse.json({ messages: [{ id: "one" }], nextPageToken: "p2" });
      }),
    );
    expect(await source().list()).toEqual(["one", "two"]);
    expect(seen).toEqual(["Label_1", "Label_1"]);
  });

  it("never falls back to the whole mailbox when the label is missing", async () => {
    server.use(
      token(),
      http.get(`${API}/labels`, () => HttpResponse.json({ labels: [] })),
    );
    await expect(source().list()).rejects.toMatchObject({ code: "label" });
  });

  it("refuses a token that can do more than read", async () => {
    for (const scope of [
      `${GMAIL_SCOPE} https://www.googleapis.com/auth/gmail.send`,
      "https://mail.google.com/",
    ]) {
      server.use(token(scope), labels);
      await expect(source().list()).rejects.toMatchObject({ code: "scope" });
    }
  });

  it("keeps secrets and response bodies out of its errors", async () => {
    server.use(
      http.post(TOKEN, () =>
        HttpResponse.json({ error: "invalid_grant refresh-value" }, { status: 400 }),
      ),
    );
    const error = await source()
      .list()
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "auth" });
    expect(String(error)).not.toMatch(/refresh-value|secret-value|invalid_grant/);
  });

  it("does not follow a redirect", async () => {
    server.use(
      token(),
      http.get(`${API}/labels`, () =>
        HttpResponse.redirect("https://evil.example.test/labels", 302),
      ),
      http.get("https://evil.example.test/labels", () => HttpResponse.json({ labels: [] })),
    );
    await expect(source().list()).rejects.toMatchObject({ code: "request" });
  });

  it("reads a nested message and verifies its sender", async () => {
    server.use(
      token(),
      message({
        headers,
        mimeType: "multipart/alternative",
        parts: [
          { mimeType: "text/plain", body: { size: 5, data: b64("plain") } },
          { mimeType: "text/html", body: { size: 11, data: b64("<p>html</p>") } },
          { mimeType: "text/plain", filename: "cv.txt", body: { size: 3, data: b64("no!") } },
        ],
      }),
    );
    expect(await source().get("abc123")).toMatchObject({
      messageId: "abc123",
      from: "jobs@linkedin.com",
      envelopeFrom: "bounce@linkedin.com",
      senderVerified: true,
      subject: "New jobs",
      text: "plain",
      html: "<p>html</p>",
    });
  });

  it("calls a message nested past the parser's depth unreadable", async () => {
    const deep = `${'{"parts":['.repeat(5000)}{}${"]}".repeat(5000)}`;
    server.use(
      token(),
      http.get(`${API}/messages/abc123`, () =>
        HttpResponse.text(`{"id":"abc123","internalDate":"1","payload":${deep}}`),
      ),
    );
    await expect(source().get("abc123")).rejects.toMatchObject({ code: "bad_response" });
  });

  it("drops a body over the cap, or one it did not receive inline", async () => {
    for (const body of [{ size: 600_000, data: b64("x") }, { size: 40 }]) {
      server.use(token(), message({ headers, mimeType: "text/html", body }));
      expect(await source().get("abc123")).toMatchObject({ text: null, html: null });
    }
  });

  it("stops reading a response past the cap", async () => {
    server.use(
      token(),
      http.get(`${API}/messages/abc123`, () => HttpResponse.text("x".repeat(3 * 1024 * 1024))),
    );
    await expect(source().get("abc123")).rejects.toMatchObject({ code: "too_large" });
  });

  it("refuses an id that could change the address", async () => {
    let requests = 0;
    server.use(
      http.post(TOKEN, () => {
        requests += 1;
        return HttpResponse.json({ access_token: "access-value", scope: GMAIL_SCOPE });
      }),
    );
    await expect(source().get("../labels")).rejects.toThrow();
    expect(requests).toBe(0);
  });
});
