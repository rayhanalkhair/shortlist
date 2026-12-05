import type { CoverLetterResult } from "@/features/cover-letters/schema";
import type { LeadExtractResult } from "@/features/intake/email/schema";
import type { FitResult } from "@/features/fit/schema";
import type { ImportParse } from "@/features/imports/schema";
import type { JobParse } from "@/features/jobs/schema";
import type { MockSummaryResult, MockTurnResult } from "@/features/prep/mock/schema";
import type { WhyAnswersResult } from "@/features/apply/why/schema";
import type { QuestionsResult } from "@/features/prep/questions/schema";
import type { TriageResult } from "@/features/intake/triage/schema";
import type { StarDraftResult } from "@/features/prep/stories/schema";
import type { TailorResult } from "@/features/resumes/schema";
import type { CriticResult } from "@/features/reviews/schema";

/**
 * Schema-valid answers per feature for the fake adapter (tests, E2E, runs without a key).
 * Typed against the real schemas, so a schema change breaks the build here first.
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
  lead_extract: {
    leads: [{ link: "l1", title: "Frontend Engineer", company: "Acme", location: "Jakarta" }],
  } satisfies LeadExtractResult,
  triage: {
    results: [{ lead: "j1", score: 82, reason: "The title matches what you are looking for." }],
  } satisfies TriageResult,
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
  critic: {
    score: 72,
    summary: "Clear and relevant; the results are thin.",
    items: [
      {
        section: "experience",
        targetRef: "i1.b1",
        severity: "medium",
        issue: "This bullet gives no result.",
        suggestion: "Say what changed because of the work, if you can back it.",
      },
      {
        section: "summary",
        targetRef: null,
        severity: "low",
        issue: "The summary does not name the role you want.",
        suggestion: "Open with the kind of role you are applying for.",
      },
    ],
  } satisfies CriticResult,
  cover_letter: {
    greeting: "Dear Hiring Team,",
    paragraphs: [
      { text: "I am applying for the Frontend Engineer role at Acme.", sources: [] },
      { text: "I built a design system in React and TypeScript.", sources: ["i1.b1"] },
    ],
    closing: "Thank you for your time. Sincerely,",
  } satisfies CoverLetterResult,
  why_answers: {
    whyCompany: { text: "Your post asks for React. I want to work on that web app.", sources: [] },
    whyRole: { text: "I built a design system in React and TypeScript.", sources: ["i1.b1"] },
  } satisfies WhyAnswersResult,
  star_draft: {
    title: "Design system in React",
    situation: "The web app needed a design system.",
    task: "I had to build it in React and TypeScript.",
    action: "Built a design system in React and TypeScript.",
    result: "The design system was built.",
    sources: ["i1.b1"],
  } satisfies StarDraftResult,
  mock_turn: {
    feedback: {
      structure: 3,
      specificity: 2,
      length: "ok",
      strengths: ["You answered the question directly."],
      fixes: ["Say what happened as a result."],
      suggestedStory: null,
      rewriteHint: "Open with the situation, then your own action.",
    },
    followUp: "What was your own part in that?",
  } satisfies MockTurnResult,
  mock_summary: {
    overall: "You answered directly. The answers need clearer results.",
    top3Fixes: [
      "Say what happened as a result.",
      "Name your own part.",
      "Open with the situation.",
    ],
    readiness: "medium",
  } satisfies MockSummaryResult,
  questions: {
    questions: [
      {
        text: "How would you get started with GraphQL?",
        kind: "technical",
        why: "The post lists it and your fit check marked it missing.",
        stories: [],
        gap: "g1",
      },
      {
        text: "Tell me about a design system you worked on.",
        kind: "technical",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
      {
        text: "How do you decide when a component is ready to share?",
        kind: "technical",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
      {
        text: "How would you find the cause of a slow page?",
        kind: "technical",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
      {
        text: "How do you keep a web app accessible?",
        kind: "technical",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
      {
        text: "Tell me about a disagreement with a teammate.",
        kind: "behavioral",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
      {
        text: "Describe a time a plan changed late.",
        kind: "behavioral",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
      {
        text: "How do you ask for help when you are stuck?",
        kind: "behavioral",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
      {
        text: "What does a good first month in this role look like?",
        kind: "role",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
      {
        text: "Why this company?",
        kind: "company",
        why: "The post points to it.",
        stories: [],
        gap: null,
      },
    ],
  } satisfies QuestionsResult,
} as const;
