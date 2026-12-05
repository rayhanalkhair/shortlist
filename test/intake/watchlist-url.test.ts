import { describe, expect, it } from "vitest";
import { parseCareersUrl } from "../../src/features/intake/watchlist/url.ts";

describe("parseCareersUrl", () => {
  it("finds the system and the board in a careers address", () => {
    const cases: [string, string, string, boolean][] = [
      ["https://boards.greenhouse.io/acme", "greenhouse", "acme", false],
      ["https://job-boards.greenhouse.io/Acme/jobs/123?gh_src=x", "greenhouse", "acme", false],
      ["https://boards.greenhouse.io/embed/job_board?for=acme", "greenhouse", "acme", false],
      ["jobs.lever.co/acme-labs/", "lever", "acme-labs", false],
      [" https://jobs.eu.lever.co/acme/abc/apply ", "lever", "acme", true],
      ["https://jobs.ashbyhq.com/acme#open", "ashby", "acme", false],
    ];
    for (const [url, ats, boardToken, eu] of cases) {
      expect(parseCareersUrl(url), url).toEqual({ ats, boardToken, eu });
    }
  });

  it("refuses other hosts, look-alikes, other schemes and board names it would not request", () => {
    for (const url of [
      "",
      "acme",
      "https://careers.example.test/acme",
      "https://jobs.lever.co.example.test/acme",
      "https://evil.example.test/jobs.lever.co/acme",
      "http://jobs.lever.co/acme",
      "constructor/acme",
      "https://__proto__/acme",
      "javascript:alert(1)",
      "https://user@jobs.lever.co/acme",
      "https://jobs.lever.co/",
      "https://jobs.lever.co/a%2Fb",
      "https://jobs.ashbyhq.com/acme.inc",
      "https://boards.greenhouse.io/embed/job_board",
    ]) {
      expect(parseCareersUrl(url), url).toBeNull();
    }
  });
});
