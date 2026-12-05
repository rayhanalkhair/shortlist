import { describe, expect, it } from "vitest";
import { fetchJobicy } from "../../src/features/intake/adapters/jobicy.ts";
import { fetchRemoteOk } from "../../src/features/intake/adapters/remoteok.ts";
import { answer, useFeedServer } from "./adapters-world.ts";

const server = useFeedServer();
const REMOTEOK = "https://remoteok.com/api";
const JOBICY = "https://jobicy.com/api/jobs";

describe("remoteok adapter", () => {
  const job = (over: Record<string, unknown> = {}) => ({
    id: "11",
    date: "2026-12-04T14:40:04+00:00",
    company: "Acme",
    position: "Frontend Engineer",
    location: "Worldwide",
    description: "<p>React work.</p>",
    url: "https://remoteOK.com/remote-jobs/11",
    ...over,
  });

  it("skips the legal notice and malformed items and links back to the Remote OK page", async () => {
    server.use(
      answer(REMOTEOK, [
        { last_updated: 1, legal: "terms" },
        job(),
        { id: "12" },
        job({ id: "13", url: "https://elsewhere.example.test/13" }),
      ]),
    );
    expect(await fetchRemoteOk()).toEqual([
      {
        externalId: "11",
        url: "https://remoteok.com/remote-jobs/11",
        title: "Frontend Engineer",
        company: "Acme",
        location: "Remote: Worldwide",
        snippet: "React work.",
        description: "React work.",
        postedAt: new Date("2026-12-04T14:40:04Z"),
        expiresAt: null,
      },
    ]);
  });

  it("refuses a body that is not a list", async () => {
    server.use(answer(REMOTEOK, { jobs: [] }));
    await expect(fetchRemoteOk()).rejects.toMatchObject({ code: "format" });
  });
});

describe("jobicy adapter", () => {
  it("maps a job, keeps the Jobicy page as the link and skips malformed ones", async () => {
    server.use(
      answer(JOBICY, {
        jobs: [
          {
            id: 7,
            url: "https://jobicy.com/jobs/7-frontend",
            jobTitle: "Frontend Engineer",
            companyName: "Acme",
            jobGeo: "APAC",
            jobExcerpt: "Short.",
            jobDescription: "<p>React work.</p>",
            pubDate: "2026-12-04T10:00:00Z",
            expiryDate: "2027-01-04T10:00:00Z",
          },
          { id: "x" },
        ],
      }),
    );
    expect(await fetchJobicy()).toEqual([
      {
        externalId: "7",
        url: "https://jobicy.com/jobs/7-frontend",
        title: "Frontend Engineer",
        company: "Acme",
        location: "Remote: APAC",
        snippet: "React work.",
        description: "React work.",
        postedAt: new Date("2026-12-04T10:00:00Z"),
        expiresAt: new Date("2027-01-04T10:00:00Z"),
      },
    ]);
  });
});
