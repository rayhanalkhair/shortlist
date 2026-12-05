import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { LeadExtractResult } from "../../src/features/intake/email/schema.ts";
import { FitResult } from "../../src/features/fit/schema.ts";
import { ImportParse } from "../../src/features/imports/schema.ts";
import { JobParse } from "../../src/features/jobs/schema.ts";
import { MockSummaryResult, MockTurnResult } from "../../src/features/prep/mock/schema.ts";
import { QuestionsResult } from "../../src/features/prep/questions/schema.ts";
import { StarDraftResult } from "../../src/features/prep/stories/schema.ts";
import { TailorResult } from "../../src/features/resumes/schema.ts";
import { toGroqSchema } from "../../src/lib/ai/json-schema.ts";
import type { ProviderAdapter, ProviderRequest } from "../../src/lib/ai/types.ts";

const FEATURES: Record<string, z.ZodType> = {
  import: ImportParse,
  parse_job: JobParse,
  fit: FitResult,
  tailor: TailorResult,
  star_draft: StarDraftResult,
  questions: QuestionsResult,
  mock_turn: MockTurnResult,
  mock_summary: MockSummaryResult,
  lead_extract: LeadExtractResult,
};

export function requestFor(
  feature: string,
  overrides: Partial<ProviderRequest> = {},
): ProviderRequest {
  const schema = FEATURES[feature];
  if (!schema) throw new Error(`no schema for ${feature}`);
  return {
    model: "openai/gpt-oss-20b",
    schemaName: feature,
    system: "Answer in the schema.",
    input: "Some input text.",
    jsonSchema: toGroqSchema(schema),
    maxOutputTokens: 1000,
    reasoningEffort: "low",
    timeoutMs: 5000,
    ...overrides,
  };
}

/**
 * Every provider adapter must pass this: for each feature it returns schema-valid JSON, a normal
 * finish reason and sane usage numbers. The Groq adapter runs it against MSW, the fake directly.
 */
export function defineAdapterContract(label: string, make: () => ProviderAdapter) {
  describe(`adapter contract: ${label}`, () => {
    it("names itself", () => {
      expect(["groq", "fake"]).toContain(make().name);
    });

    for (const [feature, schema] of Object.entries(FEATURES)) {
      it(`returns schema-valid JSON for ${feature}`, async () => {
        const response = await make().complete(requestFor(feature));
        expect(response.finishReason).toBe("stop");
        expect(typeof response.content).toBe("string");
        const parsed = schema.safeParse(JSON.parse(response.content ?? ""));
        expect(parsed.success, parsed.success ? "" : parsed.error.message).toBe(true);
      });
    }

    it("reports usage as non-negative whole numbers that add up", async () => {
      const { usage } = await make().complete(requestFor("fit"));
      expect(usage).not.toBeNull();
      if (!usage) return;
      for (const n of [usage.inputTokens, usage.outputTokens, usage.totalTokens]) {
        expect(Number.isInteger(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(0);
      }
      expect(usage.totalTokens).toBe(usage.inputTokens + usage.outputTokens);
    });
  });
}
