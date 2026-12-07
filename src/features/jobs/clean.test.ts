import { describe, expect, it } from "vitest";
import { deriveQuality, keepQuotedFlags } from "./clean";

const post = "Candidates must pay a 500,000 IDR fee before the interview. Weekends expected.";

describe("keepQuotedFlags", () => {
  it("raises an upfront fee to high whatever severity the model gave", () => {
    const flags = keepQuotedFlags(
      [{ code: "upfront_fee", severity: "low", evidence: "must pay a 500,000 IDR fee" }],
      post,
    );
    expect(flags[0]?.severity).toBe("high");
    expect(deriveQuality(flags)).toBe("avoid");
  });

  it("keeps other severities and drops a quote the post does not contain", () => {
    const flags = keepQuotedFlags(
      [
        { code: "other", severity: "low", evidence: "Weekends expected" },
        { code: "other", severity: "high", evidence: "not in the post at all" },
      ],
      post,
    );
    expect(flags).toEqual([{ code: "other", severity: "low", evidence: "Weekends expected" }]);
  });
});
