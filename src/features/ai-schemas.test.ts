import { describe, expect, it } from "vitest";
import { FitResult } from "@/features/fit/schema";
import { ImportParse } from "@/features/imports/schema";
import { JobParse } from "@/features/jobs/schema";
import { TailorResult } from "@/features/resumes/schema";

describe("AI output schemas", () => {
  it("ImportParse accepts a minimal parsed resume", () => {
    const parsed = ImportParse.parse({
      header: {
        fullName: "A. Person",
        headline: null,
        email: null,
        phone: null,
        location: null,
        links: [],
      },
      summary: null,
      items: [
        {
          kind: "experience",
          title: "Engineer",
          org: "Acme",
          location: null,
          startDate: "2020-01",
          endDate: null,
          isCurrent: true,
          bullets: ["Built things"],
        },
      ],
      skills: [{ name: "TypeScript", category: null }],
    });
    expect(parsed.items).toHaveLength(1);
  });

  it("ImportParse rejects a missing nullable field (nullable is not optional)", () => {
    expect(() =>
      ImportParse.parse({
        header: { fullName: "A", links: [] },
        summary: null,
        items: [],
        skills: [],
      }),
    ).toThrow();
  });

  it("JobParse accepts a parsed job with a red flag", () => {
    const job = JobParse.parse({
      title: "Frontend Engineer",
      company: null,
      location: "Jakarta",
      workMode: "hybrid",
      employmentType: null,
      seniority: null,
      salary: { min: null, max: null, currency: null, period: null },
      language: "en",
      mustHaves: [{ text: "React", skill: "React" }],
      niceToHaves: [],
      responsibilities: ["Ship UI"],
      redFlags: [{ code: "no_company", severity: "medium", evidence: "confidential client" }],
    });
    expect(job.redFlags[0]?.code).toBe("no_company");
  });

  it("JobParse rejects an unknown red-flag code", () => {
    expect(() =>
      JobParse.parse({
        title: "x",
        company: null,
        location: null,
        workMode: "remote",
        employmentType: null,
        seniority: null,
        salary: { min: null, max: null, currency: null, period: null },
        language: "en",
        mustHaves: [],
        niceToHaves: [],
        responsibilities: [],
        redFlags: [{ code: "made_up", severity: "low", evidence: "e" }],
      }),
    ).toThrow();
  });

  it("FitResult accepts a score and requirement statuses", () => {
    const fit = FitResult.parse({
      score: 72,
      verdict: "possible",
      requirements: [
        { text: "React", kind: "must", status: "met", evidence: ["i1.b1"], note: null },
      ],
      relevantItems: ["i1"],
      summary: "Solid match.",
    });
    expect(fit.score).toBe(72);
  });

  it("TailorResult accepts aliased items and sources", () => {
    const tailor = TailorResult.parse({
      summary: "Frontend engineer.",
      items: [{ item: "i1", bullets: [{ text: "Built UI", sources: ["i1.b1"] }] }],
      skills: ["React"],
      omittedGaps: ["Kubernetes"],
    });
    expect(tailor.items[0]?.bullets[0]?.sources).toEqual(["i1.b1"]);
  });
});
