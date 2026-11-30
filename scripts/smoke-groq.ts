/**
 * Manual live check: one real Groq call per AI feature, to confirm strict json_schema is accepted.
 * Run by hand with a key: `pnpm smoke:groq` (reads GROQ_API_KEY from the environment or .env.local).
 * Never run in CI or tests. Uses relative imports so Node can run it without a bundler.
 */
import type { z } from "zod";
import { FitResult } from "../src/features/fit/schema.ts";
import { ImportParse } from "../src/features/imports/schema.ts";
import { JobParse } from "../src/features/jobs/schema.ts";
import { TailorResult } from "../src/features/resumes/schema.ts";
import { toGroqSchema } from "../src/lib/ai/json-schema.ts";

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

interface Case {
  feature: string;
  model: string;
  schema: z.ZodType;
  maxTokens: number;
  system: string;
  input: string;
}

const CASES: Case[] = [
  {
    feature: "import",
    model: "openai/gpt-oss-120b",
    schema: ImportParse,
    maxTokens: 2500,
    system: "Extract the resume into the schema. Use null when a value is not stated.",
    input:
      "Ana Putri, Frontend Engineer, Jakarta. ana@example.com\nAcme (2021-03 to present): Built a design system in React.\nSkills: TypeScript, React",
  },
  {
    feature: "parse_job",
    model: "openai/gpt-oss-20b",
    schema: JobParse,
    maxTokens: 1500,
    system: "Parse the job post into the schema. Quote red-flag evidence verbatim from the post.",
    input:
      "Frontend Engineer at Acme, Jakarta (hybrid). Must know React and TypeScript. Nice: GraphQL. Pay a small registration fee to start.",
  },
  {
    feature: "fit",
    model: "openai/gpt-oss-20b",
    schema: FitResult,
    maxTokens: 1200,
    system: "Score the fit of the profile against the requirements. Cite evidence by alias only.",
    input:
      "Profile: i1 Frontend Engineer at Acme; i1.b1 Built a React design system. Skills: TypeScript, React.\nRequirements: must React; must TypeScript; nice GraphQL.",
  },
  {
    feature: "tailor",
    model: "openai/gpt-oss-120b",
    schema: TailorResult,
    maxTokens: 2000,
    system: "Tailor the resume. Select and rephrase only; never invent. Cite sources by alias.",
    input:
      "Job: Frontend Engineer, needs React.\nBank: i1 Frontend Engineer at Acme; i1.b1 Built a React design system. Skills: TypeScript, React.",
  },
];

async function run(key: string, c: Case): Promise<boolean> {
  const body = {
    model: c.model,
    max_completion_tokens: c.maxTokens,
    reasoning_effort: "low",
    messages: [
      { role: "system", content: c.system },
      { role: "user", content: c.input },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: c.feature, strict: true, schema: toGroqSchema(c.schema) },
    },
  };
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    console.log(`FAIL ${c.feature}: HTTP ${String(res.status)} ${text.slice(0, 400)}`);
    return false;
  }
  const json = JSON.parse(text) as {
    choices: { message: { content: string | null }; finish_reason: string }[];
    usage?: { total_tokens?: number };
  };
  const choice = json.choices[0];
  const parsed = c.schema.safeParse(JSON.parse(choice?.message.content ?? "null"));
  const tokens = String(json.usage?.total_tokens ?? "?");
  console.log(
    `${parsed.success ? "PASS" : "FAIL"} ${c.feature}: finish=${choice?.finish_reason ?? "?"} tokens=${tokens}` +
      (parsed.success ? "" : ` zod=${parsed.error.message.slice(0, 200)}`),
  );
  return parsed.success;
}

const key = process.env.GROQ_API_KEY;
if (!key) {
  console.log("GROQ_API_KEY is not set. Put it in .env.local or the environment, then rerun.");
  process.exit(2);
}

let allOk = true;
for (const c of CASES) {
  // One request at a time: the free tier allows 8K tokens per minute per model.
  allOk = (await run(key, c)) && allOk;
}
process.exit(allOk ? 0 : 1);
