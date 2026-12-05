import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { fetchBoard } from "../../src/features/intake/feeds/boards.ts";
import { isBoardToken } from "../../src/features/intake/watchlist/token.ts";
import { answer, startFeedServer } from "./adapters-world.ts";

const server = startFeedServer();
const GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/acme/jobs";
const LEVER = "https://api.lever.co/v0/postings/acme";
const LEVER_EU = "https://api.eu.lever.co/v0/postings/acme";
const ASHBY = "https://api.ashbyhq.com/posting-api/job-board/acme";

const board = (ats: "greenhouse" | "lever" | "ashby", token = "acme", eu = false) => ({
  ats,
  boardToken: token,
  name: "Acme",
  eu,
});

describe("board token", () => {
  it("accepts lower-case letters, digits and hyphens up to 64", () => {
    expect(["acme", "a-1", "a".repeat(64)].every(isBoardToken)).toBe(true);
  });

  it("refuses anything that could change the address, and sends no request for it", async () => {
    const bad = ["", "Acme", "a b", "../x", "a/b", "a?b", "a#b", "a.b", "a%2f", "a".repeat(65)];
    for (const token of bad) {
      expect(isBoardToken(token), token).toBe(false);
      for (const ats of ["greenhouse", "lever", "ashby"] as const) {
        // No handler is registered: a request would fail with another error.
        await expect(fetchBoard(board(ats, token))).rejects.toMatchObject({ code: "token" });
      }
    }
  });
});

describe("greenhouse adapter", () => {
  it("reads escaped content, any https careers host, and skips malformed items", async () => {
    let asked = "";
    server.use(
      http.get(GREENHOUSE, ({ request }) => {
        asked = new URL(request.url).search;
        return HttpResponse.json({
          jobs: [
            {
              id: 5,
              title: "Frontend Engineer",
              location: { name: "Jakarta" },
              absolute_url: "https://careers.acme.example.test/jobs?gh_jid=5",
              updated_at: "2026-12-01T00:00:00Z",
              content: "&lt;p&gt;React &amp;amp; care.&lt;/p&gt;",
            },
            { id: 6 },
            { id: 7, title: "No https", absolute_url: "http://acme.example.test/7" },
          ],
        });
      }),
    );
    expect(await fetchBoard(board("greenhouse"))).toEqual([
      {
        externalId: "acme:5",
        url: "https://careers.acme.example.test/jobs?gh_jid=5",
        title: "Frontend Engineer",
        company: "Acme",
        location: "Jakarta",
        snippet: "React & care.",
        description: "React & care.",
        postedAt: new Date("2026-12-01T00:00:00Z"),
        expiresAt: null,
      },
    ]);
    expect(asked).toBe("?content=true");
  });
});

describe("lever adapter", () => {
  const posting = {
    id: "abc",
    text: "Frontend Engineer",
    hostedUrl: "https://jobs.lever.co/acme/abc",
    categories: { location: "Jakarta" },
    workplaceType: "remote",
    createdAt: 1_764_900_000_000,
    descriptionPlain: "Build the web app.",
    lists: [{ text: "You will", content: "<li>Write React</li>" }],
    additionalPlain: "Apply soon.",
  };

  it("joins the parts of the posting and uses the host its region names", async () => {
    server.use(answer(LEVER, [posting, { id: 1 }]), answer(LEVER_EU, []));
    const [lead, ...rest] = await fetchBoard(board("lever"));
    expect(rest).toEqual([]);
    expect(lead).toMatchObject({
      externalId: "acme:abc",
      url: "https://jobs.lever.co/acme/abc",
      company: "Acme",
      location: "Remote: Jakarta",
      postedAt: new Date(1_764_900_000_000),
    });
    for (const part of ["Build the web app.", "You will", "Write React", "Apply soon."]) {
      expect(lead?.description).toContain(part);
    }
    expect(await fetchBoard(board("lever", "acme", true))).toEqual([]);
  });

  it("keeps angle brackets written in the plain text", async () => {
    const plain = "Know List<String>. If a<b then ship. Email <jobs@acme.test> today.";
    server.use(answer(LEVER, [{ ...posting, descriptionPlain: plain, additionalPlain: "" }]));
    expect((await fetchBoard(board("lever")))[0]?.description).toContain(plain);
  });

  it("keeps only links on Lever's hosts", async () => {
    server.use(answer(LEVER, [{ ...posting, hostedUrl: "https://evil.example.test/abc" }]));
    expect(await fetchBoard(board("lever"))).toEqual([]);
  });
});

describe("ashby adapter", () => {
  it("drops unlisted postings and says when a job is remote", async () => {
    const job = {
      id: "u1",
      title: "Frontend Engineer",
      location: "Singapore",
      isListed: true,
      isRemote: true,
      jobUrl: "https://jobs.ashbyhq.com/acme/u1",
      publishedAt: "2026-12-01T00:00:00Z",
      descriptionPlain: "Build it.",
    };
    server.use(answer(ASHBY, { jobs: [job, { ...job, id: "u2", isListed: false }, {}] }));
    expect(await fetchBoard(board("ashby"))).toEqual([
      expect.objectContaining({
        externalId: "acme:u1",
        location: "Remote: Singapore",
        description: "Build it.",
      }),
    ]);
  });
});
