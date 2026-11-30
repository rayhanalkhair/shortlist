import { describe, expect, it } from "vitest";
import { estimateTokens } from "./estimate";

describe("estimateTokens", () => {
  it("adds the full output allowance to the input estimate", () => {
    const est = estimateTokens({ system: "", jsonSchema: {}, input: "", maxOutputTokens: 1000 });
    // JSON.stringify({}) is 2 chars → ceil(2 / 3.5) = 1
    expect(est).toBe(1001);
  });

  it("rounds the input part up", () => {
    const est = estimateTokens({
      system: "a".repeat(7),
      jsonSchema: "",
      input: "b".repeat(0),
      maxOutputTokens: 0,
    });
    // 7 chars + 2 chars for the JSON string "" → 9 / 3.5 = 2.57 → 3
    expect(est).toBe(3);
  });

  it("grows with the schema, the system prompt and the input", () => {
    const base = { system: "s", jsonSchema: { a: 1 }, input: "i", maxOutputTokens: 100 };
    const small = estimateTokens(base);
    expect(estimateTokens({ ...base, system: "s".repeat(700) })).toBeGreaterThan(small);
    expect(estimateTokens({ ...base, input: "i".repeat(700) })).toBeGreaterThan(small);
    expect(estimateTokens({ ...base, jsonSchema: { a: "x".repeat(700) } })).toBeGreaterThan(small);
  });

  it("estimates 10K characters of input at about 2,860 tokens plus the output allowance", () => {
    const est = estimateTokens({
      system: "",
      jsonSchema: {},
      input: "x".repeat(10_000),
      maxOutputTokens: 2500,
    });
    expect(est).toBe(Math.ceil(10_002 / 3.5) + 2500);
  });
});
