/** Rough characters per token for English prose and JSON; deliberately a little pessimistic. */
export const CHARS_PER_TOKEN = 3.5;

export interface EstimateInput {
  system: string;
  jsonSchema: unknown;
  input: string;
  maxOutputTokens: number;
}

/**
 * Worst-case tokens for one request: everything we send, estimated from characters, plus the
 * full output allowance (spec §5, quota guard step 1).
 */
export function estimateTokens({
  system,
  jsonSchema,
  input,
  maxOutputTokens,
}: EstimateInput): number {
  const chars = system.length + JSON.stringify(jsonSchema).length + input.length;
  return Math.ceil(chars / CHARS_PER_TOKEN) + maxOutputTokens;
}
