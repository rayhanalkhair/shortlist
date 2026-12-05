import { describe, expect, it } from "vitest";
import { safeEqual } from "./secrets";

describe("safeEqual", () => {
  it("is true only for the same value", () => {
    expect(safeEqual("a-secret-value", "a-secret-value")).toBe(true);
    expect(safeEqual("a-secret-valuf", "a-secret-value")).toBe(false);
    expect(safeEqual("a-secret", "a-secret-value")).toBe(false);
  });

  it("never matches when either side is missing or empty", () => {
    expect(safeEqual("", "")).toBe(false);
    expect(safeEqual(null, "x")).toBe(false);
    expect(safeEqual("x", undefined)).toBe(false);
  });
});
