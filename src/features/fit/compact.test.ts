import { describe, expect, it } from "vitest";
import type { ProfileItemRow, SkillRow } from "@/features/profile/service";
import { compactProfile, profileHash } from "./compact";

const item = (n: number, over: Partial<ProfileItemRow> = {}): ProfileItemRow => ({
  id: `item-${String(n)}`,
  ownerId: "o",
  kind: "experience",
  title: `Role ${String(n)}`,
  org: `Company ${String(n)}`,
  location: "Jakarta",
  // Item 1 is the newest.
  startDate: `${String(2026 - n)}-01-01`,
  endDate: `${String(2026 - n)}-12-01`,
  isCurrent: false,
  bullets: Array.from({ length: 5 }, (_, b) => ({
    id: `bullet-${String(n)}-${String(b + 1)}`,
    text: `Item ${String(n)} bullet ${String(b + 1)} ${"x".repeat(300)}`,
  })),
  tags: [],
  sortOrder: n,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...over,
});
const skill = (name: string): SkillRow => ({
  id: name,
  ownerId: "o",
  name,
  category: null,
  createdAt: new Date(0),
});
const bank = (count: number) => ({
  items: Array.from({ length: count }, (_, i) => item(i + 1)).reverse(),
  skills: [skill("TypeScript"), skill("React")],
});

describe("compact profile", () => {
  it("lists newest first with three bullets of at most 160 characters", () => {
    const { text, aliases } = compactProfile(bank(2), 100_000);
    expect(text.split("\n")[0]).toBe("Skills: TypeScript, React");
    expect(text).toContain("i1: experience | Role 1 | Company 1 | 2025-2025");
    expect(text).toContain("i2: experience | Role 2");
    expect(text).not.toContain("bullet 4");
    for (const line of text.split("\n").filter((l) => l.startsWith("  "))) {
      expect(line.replace(/^ {2}i\d+\.b\d+: /, "").length).toBeLessThanOrEqual(160);
    }
    expect(aliases.resolve("i1.b3")).toEqual({
      kind: "bullet",
      itemId: "item-1",
      bulletId: "bullet-1-3",
    });
    expect(aliases.resolve("i1.b4")).toBeNull();
  });

  it("puts a current role first", () => {
    const items = [item(1), item(9, { isCurrent: true, endDate: null })];
    expect(compactProfile({ items, skills: [] }, 100_000).text).toContain(
      "i1: experience | Role 9",
    );
  });

  it("drops the oldest bullets first, and an alias that was dropped no longer resolves", () => {
    const full = compactProfile(bank(15), 100_000).text.length;
    const { text, aliases } = compactProfile(bank(15), full - 1000);
    expect(text.length).toBeLessThanOrEqual(full - 1000);
    expect(text).toContain("Item 1 bullet 3");
    expect(text).not.toContain("Item 15 bullet 1");
    expect(aliases.resolve("i15")).toEqual({ kind: "item", itemId: "item-15" });
    expect(aliases.resolve("i15.b1")).toBeNull();
  });

  it("drops whole old items when bullets are not enough", () => {
    const { text, aliases } = compactProfile(bank(15), 300);
    expect(text.length).toBeLessThanOrEqual(300);
    expect(text).toContain("i1: experience");
    expect(aliases.resolve("i15")).toBeNull();
  });

  it("fits any budget, even a tiny one", () => {
    expect(compactProfile(bank(3), 0).text.length).toBeLessThan(40);
  });
});

describe("profile hash", () => {
  it("ignores order and changes with content", () => {
    const a = bank(3);
    const same = { items: [...a.items].reverse(), skills: [...a.skills].reverse() };
    expect(profileHash(same)).toBe(profileHash(a));
    const edited = {
      ...a,
      items: a.items.map((i, n) => (n === 0 ? { ...i, title: "Changed" } : i)),
    };
    expect(profileHash(edited)).not.toBe(profileHash(a));
    expect(profileHash({ ...a, skills: [skill("Go")] })).not.toBe(profileHash(a));
  });
});
