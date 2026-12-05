import type { FitResult } from "@/features/fit/schema";
import type { ImportParse } from "@/features/imports/schema";
import type { JobParse } from "@/features/jobs/schema";
import type { TailorResult } from "@/features/resumes/schema";

/**
 * Schema-valid answers per feature for the fake adapter (tests, E2E, runs without a key).
 * Typed against the real schemas, so a schema change breaks the build here first.
 * `critic` and `cover_letter` have no schema yet (phase 5), so the fake cannot serve them.
 */
export const FAKE_FIXTURES = {
  import: {
    header: {
      fullName: "Ana Putri",
      headline: "Frontend Engineer",
      email: "ana@example.test",
      phone: null,
      location: "Jakarta",
      links: [],
    },
    summary: "Frontend engineer focused on design systems.",
    items: [
      {
        kind: "experience",
        title: "Frontend Engineer",
        org: "Acme",
        location: "Jakarta",
        startDate: "2021-03",
        endDate: null,
        isCurrent: true,
        bullets: ["Built a design system in React and TypeScript."],
      },
    ],
    skills: [
      { name: "TypeScript", category: "Languages" },
      { name: "React", category: "Frameworks" },
    ],
  } satisfies ImportParse,
  parse_job: {
    title: "Frontend Engineer",
    company: "Acme",
    location: "Jakarta",
    workMode: "hybrid",
    employmentType: "Full-time",
    seniority: "Mid",
    salary: { min: null, max: null, currency: null, period: null },
    language: "en",
    mustHaves: [{ text: "React", skill: "React" }],
    niceToHaves: [{ text: "GraphQL", skill: "GraphQL" }],
    responsibilities: ["Build and maintain the web app."],
    // Dropped by the evidence check unless the pasted post really says this.
    redFlags: [{ code: "off_platform_contact", severity: "medium", evidence: "WhatsApp" }],
  } satisfies JobParse,
  fit: {
    score: 78,
    verdict: "possible",
    requirements: [
      { text: "React", kind: "must", status: "met", evidence: ["i1.b1"], note: null },
      {
        text: "GraphQL",
        kind: "nice",
        status: "missing",
        evidence: [],
        note: "Not in the profile.",
      },
    ],
    relevantItems: ["i1"],
    summary: "Strong on the must-haves; GraphQL is missing.",
  } satisfies FitResult,
  tailor: {
    summary: "Frontend engineer with a design-system background.",
    items: [
      {
        item: "i1",
        bullets: [{ text: "Built a design system in React and TypeScript.", sources: ["i1.b1"] }],
      },
    ],
    skills: ["TypeScript", "React"],
    omittedGaps: ["GraphQL"],
  } satisfies TailorResult,
} as const;
