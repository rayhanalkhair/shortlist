import { describe, expect, it } from "vitest";
import { formatResetWib, modelLabel, quotaLevel, quotaPercent } from "./format";

describe("quota formatting", () => {
  it("turns tokens used into a whole percent of the daily limit, clamped to 0..100", () => {
    expect(quotaPercent(0, 190_000)).toBe(0);
    expect(quotaPercent(95_000, 190_000)).toBe(50);
    expect(quotaPercent(1, 190_000)).toBe(1); // never rounds a non-zero use down to nothing
    expect(quotaPercent(190_000, 190_000)).toBe(100);
    expect(quotaPercent(250_000, 190_000)).toBe(100);
    expect(quotaPercent(10, 0)).toBe(100); // a zero limit is "full", never NaN
  });

  it("names a level so the meter never relies on colour alone", () => {
    expect(quotaLevel(0)).toBe("ok");
    expect(quotaLevel(79)).toBe("ok");
    expect(quotaLevel(80)).toBe("high");
    expect(quotaLevel(99)).toBe("high");
    expect(quotaLevel(100)).toBe("full");
  });

  it("shows the model id without its vendor prefix", () => {
    expect(modelLabel("openai/gpt-oss-20b")).toBe("gpt-oss-20b");
    expect(modelLabel("plain")).toBe("plain");
  });

  it("shows the reset time in WIB (UTC+7)", () => {
    expect(formatResetWib("2030-01-02T00:00:00.000Z")).toBe("07:00 WIB");
    expect(formatResetWib("2030-01-02T18:30:00.000Z")).toBe("01:30 WIB");
  });
});
