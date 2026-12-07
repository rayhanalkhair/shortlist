import { describe, expect, it } from "vitest";
import { buildAliases, resolveAliases, resolveCitations } from "./aliases";

const items = [
  { id: "item-a", bullets: [{ id: "bullet-a1" }, { id: "bullet-a2" }] },
  { id: "item-b", bullets: [{ id: "bullet-b1" }] },
  { id: "item-c", bullets: [] },
];

describe("buildAliases", () => {
  const aliases = buildAliases(items);

  it("numbers items and bullets from 1 in order", () => {
    expect(aliases.itemAlias("item-a")).toBe("i1");
    expect(aliases.itemAlias("item-c")).toBe("i3");
    expect(aliases.bulletAlias("item-a", "bullet-a2")).toBe("i1.b2");
    expect(aliases.bulletAlias("item-b", "bullet-b1")).toBe("i2.b1");
  });

  it("never puts a uuid into an alias", () => {
    const itemId = crypto.randomUUID();
    const bulletId = crypto.randomUUID();
    const a = buildAliases([{ id: itemId, bullets: [{ id: bulletId }] }]);
    expect(a.itemAlias(itemId)).toMatch(/^i\d+$/);
    expect(a.bulletAlias(itemId, bulletId)).toMatch(/^i\d+\.b\d+$/);
  });

  it("resolves an item alias back to its id", () => {
    expect(aliases.resolve("i2")).toEqual({ kind: "item", itemId: "item-b" });
  });

  it("resolves a bullet alias back to the item and bullet ids", () => {
    expect(aliases.resolve("i1.b2")).toEqual({
      kind: "bullet",
      itemId: "item-a",
      bulletId: "bullet-a2",
    });
  });

  it("returns null for an unknown item, an unknown bullet, or a malformed alias", () => {
    for (const bad of [
      "i9",
      "i1.b9",
      "i3.b1",
      "x1",
      "i",
      "i1.b",
      "i1.b0",
      "i0",
      "I1",
      " i1",
      "i1 ",
      "i1.b1.b1",
      "",
    ]) {
      expect(aliases.resolve(bad), bad).toBeNull();
    }
  });

  it("returns null for ids it was not built with", () => {
    expect(aliases.itemAlias("nope")).toBeNull();
    expect(aliases.bulletAlias("item-a", "bullet-b1")).toBeNull(); // bullet of another item
  });
});

describe("resolveAliases", () => {
  const aliases = buildAliases(items);

  it("returns every resolved target when all aliases are known", () => {
    const result = resolveAliases(aliases, ["i1", "i1.b1", "i2.b1"]);
    expect(result).toEqual({
      ok: true,
      data: [
        { kind: "item", itemId: "item-a" },
        { kind: "bullet", itemId: "item-a", bulletId: "bullet-a1" },
        { kind: "bullet", itemId: "item-b", bulletId: "bullet-b1" },
      ],
    });
  });

  it("treats a single unknown alias as a fabrication failure naming it", () => {
    const result = resolveAliases(aliases, ["i1", "i7.b2"]);
    expect(result).toMatchObject({ ok: false, error: { code: "schema" } });
    expect(result.ok ? "" : result.error.message).toContain("i7.b2");
  });

  it("accepts an empty list", () => {
    expect(resolveAliases(aliases, [])).toEqual({ ok: true, data: [] });
  });
});

describe("resolveCitations", () => {
  const aliases = buildAliases(items);

  it("drops labels that are not shaped like an alias", () => {
    expect(resolveCitations(aliases, ["Skills", "post", " i2 "])).toEqual({
      ok: true,
      data: [{ kind: "item", itemId: "item-b" }],
    });
  });

  it("still refuses an alias-shaped id that does not exist", () => {
    const result = resolveCitations(aliases, ["skills", "i99"]);
    expect(result).toMatchObject({ ok: false, error: { code: "schema" } });
  });
});
