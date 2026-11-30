import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FitResult } from "@/features/fit/schema";
import { ImportParse } from "@/features/imports/schema";
import { JobParse } from "@/features/jobs/schema";
import { TailorResult } from "@/features/resumes/schema";
import { STRIPPED_KEYWORDS, findStrictViolations, toGroqSchema } from "./json-schema";

const SCHEMAS = { ImportParse, JobParse, FitResult, TailorResult } as const;

function collectKeys(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node) collectKeys(item, out);
  } else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      out.add(key);
      collectKeys(value, out);
    }
  }
  return out;
}

describe("toGroqSchema", () => {
  it.each(Object.entries(SCHEMAS))("%s has no strict-mode violations", (_name, schema) => {
    expect(findStrictViolations(toGroqSchema(schema))).toEqual([]);
  });

  it.each(Object.entries(SCHEMAS))("%s contains no stripped keyword", (_name, schema) => {
    const keys = collectKeys(toGroqSchema(schema));
    for (const keyword of STRIPPED_KEYWORDS) expect(keys.has(keyword)).toBe(false);
  });

  it("sets additionalProperties: false on every object, nested ones included", () => {
    const schema = toGroqSchema(
      z.object({ inner: z.object({ deep: z.array(z.object({ a: z.string() })) }) }),
    );
    expect(findStrictViolations(schema)).toEqual([]);
    expect(JSON.stringify(schema).match(/"additionalProperties":false/g)).toHaveLength(3);
  });

  it("strips format and numeric and length bounds but keeps the types", () => {
    const schema = toGroqSchema(
      z.object({
        id: z.uuid(),
        email: z.email().min(3).max(50),
        score: z.number().int().min(0).max(100),
        tags: z.array(z.string()).min(1).max(5),
      }),
    ) as { properties: Record<string, Record<string, unknown>> };
    expect(schema.properties.id).toEqual({ type: "string" });
    expect(schema.properties.email).toEqual({ type: "string" });
    expect(schema.properties.score).toEqual({ type: "integer" });
    expect(schema.properties.tags).toEqual({ type: "array", items: { type: "string" } });
  });

  it("renders nullable fields as required, never optional", () => {
    const schema = toGroqSchema(z.object({ note: z.string().nullable() })) as {
      required: string[];
    };
    expect(schema.required).toEqual(["note"]);
  });

  it("keeps a property whose NAME looks like a stripped keyword", () => {
    const schema = toGroqSchema(
      z.object({
        format: z.string(),
        default: z.string().nullable(),
        pattern: z.string(),
        minimum: z.number().int(),
        maxLength: z.string(),
      }),
    ) as { properties: Record<string, unknown>; required: string[] };
    const names = ["format", "default", "pattern", "minimum", "maxLength"];
    expect(Object.keys(schema.properties)).toEqual(names);
    expect(schema.required).toEqual(names);
    expect(findStrictViolations(schema)).toEqual([]);
  });

  it("does not mutate the schema it was given", () => {
    const zodSchema = z.object({ n: z.number().int().min(1) });
    toGroqSchema(zodSchema);
    expect(z.toJSONSchema(zodSchema)).toHaveProperty("properties.n.minimum", 1);
  });
});

describe("findStrictViolations", () => {
  it("flags an optional field because it is missing from required", () => {
    const raw = z.toJSONSchema(z.object({ a: z.string(), b: z.string().optional() }));
    const violations = findStrictViolations(raw);
    expect(violations.some((v) => v.includes("b") && v.includes("required"))).toBe(true);
  });

  it("flags a required key that has no property", () => {
    const violations = findStrictViolations({
      type: "object",
      properties: { a: { type: "string" } },
      required: ["a", "ghost"],
      additionalProperties: false,
    });
    expect(violations.some((v) => v.includes("ghost"))).toBe(true);
  });

  it("flags an object that allows extra properties", () => {
    const violations = findStrictViolations({
      type: "object",
      properties: { a: { type: "string" } },
      required: ["a"],
    });
    expect(violations.some((v) => v.includes("additionalProperties"))).toBe(true);
  });

  it("flags a stripped keyword left in a schema", () => {
    const violations = findStrictViolations({
      type: "object",
      properties: { a: { type: "string", format: "uuid" } },
      required: ["a"],
      additionalProperties: false,
    });
    expect(violations.some((v) => v.includes("format"))).toBe(true);
  });
});
