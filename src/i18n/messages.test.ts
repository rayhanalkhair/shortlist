import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP } from "@/config/app";

const load = (locale: string) =>
  JSON.parse(readFileSync(join(process.cwd(), "messages", `${locale}.json`), "utf8")) as Record<
    string,
    unknown
  >;

function leaves(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (typeof value !== "object" || value === null) return [[path, String(value)]];
  return Object.entries(value).flatMap(([k, v]) => leaves(v, path === "" ? k : `${path}.${k}`));
}

describe("message files", () => {
  const en = leaves(load("en"));
  const id = leaves(load("id"));

  it("have no empty strings", () => {
    for (const [key, text] of [...en, ...id]) expect(text.trim(), key).not.toBe("");
  });

  it("never repeat the app name (it comes from src/config/app.ts)", () => {
    for (const [key, text] of [...en, ...id]) {
      expect(text.toLowerCase(), key).not.toContain(APP.name.toLowerCase());
    }
  });

  it("have no Indonesian key that is missing from English (English is the fallback)", () => {
    const enKeys = new Set(en.map(([k]) => k));
    expect(id.map(([k]) => k).filter((k) => !enKeys.has(k))).toEqual([]);
  });

  it("use no exclamation marks and no emoji (spec §11 copy rules)", () => {
    for (const [key, text] of [...en, ...id]) {
      expect(text, key).not.toContain("!");
      expect(/\p{Extended_Pictographic}/u.test(text), key).toBe(false);
    }
  });
});
