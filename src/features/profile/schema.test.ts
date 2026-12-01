import { describe, expect, it } from "vitest";
import { ItemInputSchema, ProfileInputSchema, toDbDate } from "./schema";

const item = (over: Record<string, unknown> = {}) => ({
  kind: "experience",
  title: "Engineer",
  ...over,
});

describe("profile schemas", () => {
  it("turns blank optional text into null and trims", () => {
    const parsed = ProfileInputSchema.parse({
      fullName: "  Ana ",
      headline: "  ",
      phone: undefined,
    });
    expect(parsed.fullName).toBe("Ana");
    expect(parsed.headline).toBeNull();
    expect(parsed.phone).toBeNull();
    expect(parsed.links).toEqual([]);
  });

  it("only accepts http(s) links", () => {
    const bad = ProfileInputSchema.safeParse({
      fullName: "Ana",
      links: [{ label: "x", url: "javascript:alert(1)" }],
    });
    expect(bad.success).toBe(false);
  });

  it("rejects impossible dates and an end before the start", () => {
    expect(ItemInputSchema.safeParse(item({ startDate: "2021-02-31" })).success).toBe(false);
    expect(ItemInputSchema.safeParse(item({ startDate: "March 2021" })).success).toBe(false);
    const reversed = ItemInputSchema.safeParse(item({ startDate: "2022-05", endDate: "2021-01" }));
    expect(reversed.success).toBe(false);
    expect(
      ItemInputSchema.safeParse(item({ startDate: "2021-05", endDate: "2022-01" })).success,
    ).toBe(true);
  });

  it("rejects blank bullets and more than 20 bullets", () => {
    expect(ItemInputSchema.safeParse(item({ bullets: [{ text: "   " }] })).success).toBe(false);
    const many = Array.from({ length: 21 }, (_, i) => ({ text: `b${String(i)}` }));
    expect(ItemInputSchema.safeParse(item({ bullets: many })).success).toBe(false);
  });

  it("converts months to the first day", () => {
    expect(toDbDate("2021-03")).toBe("2021-03-01");
    expect(toDbDate("2021-03-15")).toBe("2021-03-15");
    expect(toDbDate("nope")).toBeNull();
    expect(toDbDate(null)).toBeNull();
  });
});
