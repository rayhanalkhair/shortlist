import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { fetchHimalayas } from "../../src/features/intake/feeds/himalayas.ts";
import { FeedError, fetchJson, MAX_FEED_BYTES } from "../../src/features/intake/feeds/types.ts";
import { answer, startFeedServer } from "./adapters-world.ts";

const server = startFeedServer();
const URL_ = "https://himalayas.app/jobs/api";

const job = (over: Record<string, unknown> = {}) => ({
  guid: "https://himalayas.app/companies/acme/jobs/frontend",
  applicationLink: "https://himalayas.app/companies/acme/jobs/frontend",
  title: "Frontend Engineer",
  companyName: "Acme",
  locationRestrictions: ["Indonesia", "Singapore"],
  excerpt: "Build the web app.",
  description: "<p>Build the <b>web app</b> in React &amp; keep it fast.</p>",
  pubDate: 1_764_900_000,
  expiryDate: 1_767_500_000,
  ...over,
});

describe("himalayas adapter", () => {
  it("maps a job and keeps the apply link as written", async () => {
    const seen: string[] = [];
    server.use(
      http.get(URL_, ({ request }) => {
        seen.push(request.url, request.headers.get("user-agent") ?? "");
        return HttpResponse.json({ jobs: [job()] });
      }),
    );
    expect(await fetchHimalayas()).toEqual([
      {
        externalId: "https://himalayas.app/companies/acme/jobs/frontend",
        url: "https://himalayas.app/companies/acme/jobs/frontend",
        title: "Frontend Engineer",
        company: "Acme",
        location: "Remote: Indonesia, Singapore",
        snippet: "Build the web app in React & keep it fast.",
        description: "Build the web app in React & keep it fast.",
        postedAt: new Date(1_764_900_000_000),
        expiresAt: new Date(1_767_500_000_000),
      },
    ]);
    expect(seen).toEqual([`${URL_}?limit=20`, "job-search-client/1.0"]);
  });

  it("fails when no item has the expected shape, so a changed feed is not read as empty", async () => {
    server.use(answer(URL_, { jobs: [job({ pubDate: "today" }), job({ title: 4 })] }));
    await expect(fetchHimalayas()).rejects.toMatchObject({ code: "format" });
  });

  it("keeps the whole list of countries, so the location filter sees every one", async () => {
    const countries = [...Array.from({ length: 150 }, (_, i) => `Country ${String(i)}`), "Zambia"];
    server.use(answer(URL_, { jobs: [job({ locationRestrictions: countries })] }));
    expect((await fetchHimalayas())[0]?.location).toContain("Zambia");
  });

  it("skips a malformed item and an item whose link is not https on the source's host", async () => {
    server.use(
      answer(URL_, {
        jobs: [
          { title: 5 },
          null,
          job({ guid: "a", applicationLink: "http://himalayas.app/a" }),
          job({ guid: "b", applicationLink: "https://evil.example.test/b" }),
          job({ guid: "c", applicationLink: "https://himalayas.app.evil.example.test/c" }),
          job({ guid: "d", applicationLink: "https://u:p@himalayas.app/d" }),
          job({ guid: "ok", pubDate: undefined, expiryDate: 9e18, locationRestrictions: [] }),
        ],
      }),
    );
    const leads = await fetchHimalayas();
    expect(leads.map((l) => l.externalId)).toEqual(["ok"]);
    expect(leads[0]).toMatchObject({ location: "Remote", postedAt: null, expiresAt: null });
  });

  it("refuses a redirect, an error status, a non-JSON body, a wrong shape and an oversize body", async () => {
    const cases: [() => Response, string][] = [
      [() => new HttpResponse(null, { status: 302, headers: { location: URL_ } }), "status"],
      [() => new HttpResponse("no", { status: 500 }), "status"],
      [() => new HttpResponse("<html>"), "format"],
      [() => HttpResponse.json({ nope: [] }), "format"],
      [() => new HttpResponse("x".repeat(MAX_FEED_BYTES + 1)), "too_large"],
    ];
    for (const [response, code] of cases) {
      server.use(http.get(URL_, response));
      await expect(fetchHimalayas()).rejects.toMatchObject({ code });
    }
  });

  it("gives up on a source that does not answer, and never leaves https", async () => {
    const hang: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      });
    await expect(fetchJson(URL_, hang, 20)).rejects.toMatchObject({ code: "network" });
    await expect(fetchJson("http://himalayas.app/jobs/api")).rejects.toBeInstanceOf(FeedError);
  });
});
