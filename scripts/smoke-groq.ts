/**
 * Manual live check: one real Groq call per text AI feature, to confirm strict json_schema is
 * accepted, the answer parses and it fits the feature's output allowance.
 * Run by hand with a key: `pnpm smoke:groq` (reads GROQ_API_KEY from the environment or .env.local).
 * Never run in CI or tests. Sends only the invented text below, never real data.
 *
 * Models and output allowances come from `src/config/ai.ts`; system prompts and, where easy, input
 * builders come from the features themselves, so a prompt change is what gets checked. The script
 * calls the API directly instead of the app's adapter (the import guard keeps adapters out of
 * scripts), so its request shape is a copy of the adapter's.
 *
 * Pacing: the free tier allows 8K tokens a minute per model. Before each call the script waits
 * until the rate-limit headers of the previous answer say there is room, and retries a 429 once.
 */
import type { z } from "zod";
import { AI_FEATURES } from "../src/config/ai.ts";
import { CoverLetterResult } from "../src/features/cover-letters/schema.ts";
import {
  SYSTEM_PROMPT as LETTER_SYSTEM,
  buildLetterInput,
} from "../src/features/cover-letters/prompt.ts";
import { WhyAnswersResult } from "../src/features/apply/why/schema.ts";
import { SYSTEM_PROMPT as WHY_SYSTEM, buildWhyInput } from "../src/features/apply/why/prompt.ts";
import { FitResult } from "../src/features/fit/schema.ts";
import { buildJobBlock } from "../src/features/fit/prompt.ts";
import { ImportParse } from "../src/features/imports/schema.ts";
import { JobParse } from "../src/features/jobs/schema.ts";
import { LeadExtractResult } from "../src/features/intake/email/schema.ts";
import { TriageResult } from "../src/features/intake/triage/schema.ts";
import { TRIAGE_SYSTEM_PROMPT, buildTriageInput } from "../src/features/intake/triage/prompt.ts";
import { MockSummaryResult, MockTurnResult } from "../src/features/prep/mock/schema.ts";
import { TURN_SYSTEM_PROMPT, buildTurnInput } from "../src/features/prep/mock/prompt.ts";
import { QuestionsResult } from "../src/features/prep/questions/schema.ts";
import {
  SYSTEM_PROMPT as QUESTIONS_SYSTEM,
  buildQuestionsInput,
} from "../src/features/prep/questions/prompt.ts";
import { StarDraftResult } from "../src/features/prep/stories/schema.ts";
import {
  SYSTEM_PROMPT as STAR_SYSTEM,
  buildDraftInput,
} from "../src/features/prep/stories/prompt.ts";
import { CriticResult } from "../src/features/reviews/schema.ts";
import {
  SYSTEM_PROMPT as CRITIC_SYSTEM,
  buildCriticInput,
} from "../src/features/reviews/prompt.ts";
import { TailorResult } from "../src/features/resumes/schema.ts";
import { toGroqSchema } from "../src/lib/ai/json-schema.ts";
import type { TextAiFeature } from "../src/lib/db/schema/ai-calls.ts";

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

interface Case {
  feature: TextAiFeature;
  schema: z.ZodType;
  system: string;
  input: string;
}

const JOB = {
  title: "Frontend Engineer",
  seniority: null,
  company: "Acme",
  mustHaves: [
    { text: "React and TypeScript", skill: "React" },
    { text: "Testing a web app", skill: null },
  ],
  niceToHaves: [{ text: "GraphQL", skill: "GraphQL" }],
  responsibilities: ["Build and maintain the web app", "Review code with the team"],
};
const JOB_BLOCK = buildJobBlock(JOB);
const POST =
  "Acme builds scheduling software for clinics. Frontend Engineer, Jakarta, hybrid. You will build the web app in React and TypeScript. Nice to have: GraphQL.";
const PROFILE = [
  "i1: experience | Frontend Engineer | Acme",
  "  i1.b1: Built a design system in React and TypeScript used by four teams.",
  "  i1.b2: Wrote the end-to-end tests for the checkout flow.",
  "Skills: TypeScript, React",
].join("\n");
const ANSWER =
  "At Acme I built the design system in React. Four teams used it. I wrote the components and the tests, and it cut the time to build a new screen.";

const CASES: Case[] = [
  {
    feature: "import",
    schema: ImportParse,
    system: "Extract the resume into the schema. Use null when a value is not stated.",
    input:
      "Ana Putri, Frontend Engineer, Jakarta. ana@example.com\nAcme (2021-03 to present): Built a design system in React.\nSkills: TypeScript, React",
  },
  {
    feature: "parse_job",
    schema: JobParse,
    system: "Parse the job post into the schema. Quote red-flag evidence verbatim from the post.",
    input:
      "Frontend Engineer at Acme, Jakarta (hybrid). Must know React and TypeScript. Nice: GraphQL. Pay a small registration fee to start.",
  },
  {
    feature: "fit",
    schema: FitResult,
    system: "Score the fit of the profile against the requirements. Cite evidence by alias only.",
    input:
      "Profile: i1 Frontend Engineer at Acme; i1.b1 Built a React design system. Skills: TypeScript, React.\nRequirements: must React; must TypeScript; nice GraphQL.",
  },
  {
    feature: "tailor",
    schema: TailorResult,
    system: "Tailor the resume. Select and rephrase only; never invent. Cite sources by alias.",
    input:
      "Job: Frontend Engineer, needs React.\nBank: i1 Frontend Engineer at Acme; i1.b1 Built a React design system. Skills: TypeScript, React.",
  },
  {
    feature: "star_draft",
    schema: StarDraftResult,
    system: STAR_SYSTEM,
    input: buildDraftInput(PROFILE.split("\nSkills")[0] ?? PROFILE, "the design system"),
  },
  {
    feature: "questions",
    schema: QuestionsResult,
    system: QUESTIONS_SYSTEM,
    input: buildQuestionsInput(
      JOB,
      [{ kind: "nice", status: "missing", text: "GraphQL" }],
      ["Design system for four teams"],
    ),
  },
  {
    feature: "critic",
    schema: CriticResult,
    system: CRITIC_SYSTEM,
    input: buildCriticInput(JOB_BLOCK, PROFILE),
  },
  {
    feature: "cover_letter",
    schema: CoverLetterResult,
    system: LETTER_SYSTEM,
    input: buildLetterInput(JOB_BLOCK, "Ana Putri", PROFILE),
  },
  {
    feature: "mock_turn",
    schema: MockTurnResult,
    system: TURN_SYSTEM_PROMPT,
    input: buildTurnInput({
      job: JOB,
      previous: [],
      titles: ["Design system for four teams"],
      question: "Tell me about a time you built something many people used.",
      answer: ANSWER,
    }),
  },
  {
    feature: "mock_summary",
    schema: MockSummaryResult,
    system:
      "You sum up one practice interview from the scores and fixes noted on its answers.\n" +
      "Use only the notes. overall: two or three plain sentences. top3Fixes: three short sentences. readiness: low, medium or high.",
    input:
      "Answer 1 | structure 3 | specifics 4 | length ok | fixes: Say what happened as a result.\n" +
      "Answer 2 | structure 4 | specifics 3 | length short | fixes: Name your own part.",
  },
  {
    feature: "why_answers",
    schema: WhyAnswersResult,
    system: WHY_SYSTEM,
    input: buildWhyInput(JOB_BLOCK, POST, PROFILE),
  },
  {
    feature: "lead_extract",
    schema: LeadExtractResult,
    system:
      "You list the job openings in part of a job-alert email. Links appear as aliases such as [l1]. " +
      "For each opening give link (the alias), title, company and location (null when not said). Skip settings and unsubscribe links.",
    input:
      "Jobs for you\nFrontend Engineer - Acme - Jakarta [l1]\nBackend Engineer - Beta - Remote [l2]\nChange your alert settings [l3]\nUnsubscribe [l4]",
  },
  {
    feature: "triage",
    schema: TriageResult,
    system: TRIAGE_SYSTEM_PROMPT,
    input: buildTriageInput(
      {
        targetTitles: ["Frontend Engineer"],
        locations: ["Jakarta"],
        remoteOk: true,
      } as Parameters<typeof buildTriageInput>[0],
      ["TypeScript", "React"],
      [
        {
          title: "Frontend Engineer",
          company: "Acme",
          location: "Jakarta",
          snippet: "React web app",
        },
        { title: "Accountant", company: "Beta", location: "Surabaya", snippet: null },
      ] as Parameters<typeof buildTriageInput>[2],
    ),
  },
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** "7.66s", "1m5s" or "450ms" to milliseconds; unknown becomes a full minute. */
function waitFrom(reset: string | null): number {
  if (!reset) return 60_000;
  const m = /^(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/.exec(reset.trim());
  if (!m) return 60_000;
  return Math.ceil(Number(m[1] ?? 0) * 60_000 + Number(m[2] ?? 0) * 1000 + Number(m[3] ?? 0));
}

let roomTokens = Number.POSITIVE_INFINITY;
let roomResets = 0;

async function run(key: string, c: Case): Promise<boolean> {
  const config = AI_FEATURES[c.feature];
  const jsonSchema = toGroqSchema(c.schema);
  const body = {
    model: config.model,
    max_completion_tokens: config.maxOutputTokens,
    reasoning_effort: config.reasoningEffort,
    messages: [
      { role: "system", content: c.system },
      { role: "user", content: c.input },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: c.feature, strict: true, schema: jsonSchema },
    },
  };
  const need = config.maxOutputTokens + Math.ceil((c.system.length + c.input.length) / 3.5) + 200;
  if (roomTokens < need) await sleep(roomResets + 1000);

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const remaining = Number(res.headers.get("x-ratelimit-remaining-tokens"));
    roomTokens = Number.isFinite(remaining) ? remaining : Number.POSITIVE_INFINITY;
    roomResets = waitFrom(res.headers.get("x-ratelimit-reset-tokens"));
    const text = await res.text();
    if (res.status === 429 && attempt === 1) {
      const retry = Number(res.headers.get("retry-after"));
      await sleep((Number.isFinite(retry) && retry > 0 ? retry : 30) * 1000 + 1000);
      continue;
    }
    if (!res.ok) {
      console.log(`FAIL ${c.feature}: HTTP ${String(res.status)} ${text.slice(0, 300)}`);
      return false;
    }
    const json = JSON.parse(text) as {
      choices: { message: { content: string | null }; finish_reason: string }[];
      usage?: { total_tokens?: number; completion_tokens?: number };
    };
    const choice = json.choices[0];
    let parsed: z.ZodSafeParseResult<unknown>;
    try {
      parsed = c.schema.safeParse(JSON.parse(choice?.message.content ?? "null"));
    } catch {
      console.log(
        `FAIL ${c.feature}: the answer was not JSON (finish=${choice?.finish_reason ?? "?"})`,
      );
      return false;
    }
    const stopped = choice?.finish_reason === "stop";
    const tokens = String(json.usage?.total_tokens ?? "?");
    const out = String(json.usage?.completion_tokens ?? "?");
    console.log(
      `${parsed.success && stopped ? "PASS" : "FAIL"} ${c.feature}: finish=${choice?.finish_reason ?? "?"} ` +
        `tokens=${tokens} output=${out}/${String(config.maxOutputTokens)} model=${config.model}` +
        (parsed.success ? "" : ` zod=${parsed.error.message.slice(0, 200)}`),
    );
    return parsed.success && stopped;
  }
  return false;
}

const key = process.env.GROQ_API_KEY;
if (!key) {
  console.log("GROQ_API_KEY is not set. Put it in .env.local or the environment, then rerun.");
  process.exit(2);
}

const only = process.argv.slice(2);
let allOk = true;
for (const c of CASES) {
  if (only.length > 0 && !only.includes(c.feature)) continue;
  // One request at a time, paced by the rate-limit headers.
  allOk = (await run(key, c)) && allOk;
}
process.exit(allOk ? 0 : 1);
