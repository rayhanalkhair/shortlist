import { z } from "zod";

/**
 * Keywords removed before a schema is sent to Groq strict mode. Provisional: taken from the spec
 * (`$schema`, `format`, numeric and length bounds) until the live `smoke:groq` run confirms
 * what Groq accepts. Bounds are enforced in Zod after parsing instead.
 */
export const STRIPPED_KEYWORDS = [
  "$schema",
  "format",
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "default",
] as const;

type JsonNode = Record<string, unknown>;

function isNode(value: unknown): value is JsonNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strip(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strip);
  if (!isNode(node)) return node;
  const out: JsonNode = {};
  for (const [key, value] of Object.entries(node)) {
    if ((STRIPPED_KEYWORDS as readonly string[]).includes(key)) continue;
    if (key === "properties" && isNode(value)) {
      // The keys of a `properties` map are field names, not keywords: keep them all and strip
      // inside each field's own schema. (A field called `format` must survive.)
      out[key] = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [name, strip(child)]),
      );
    } else {
      out[key] = strip(value);
    }
  }
  return out;
}

/** Zod schema → JSON Schema in the shape Groq strict mode accepts. Does not mutate its input. */
export function toGroqSchema(schema: z.ZodType): JsonNode {
  const raw = z.toJSONSchema(schema, { target: "draft-7", io: "output" });
  return strip(raw) as JsonNode;
}

/**
 * Lists everything in a JSON Schema that strict mode rejects: objects that allow extra
 * properties, properties missing from `required` (i.e. `.optional()`), required keys with no
 * property, `$ref`, and any stripped keyword. An empty array means the schema is clean.
 */
export function findStrictViolations(schema: unknown, path = "$"): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((item, i) => findStrictViolations(item, `${path}[${String(i)}]`));
  }
  if (!isNode(schema)) return [];

  const violations: string[] = [];
  for (const keyword of [...STRIPPED_KEYWORDS, "$ref"]) {
    if (keyword in schema) violations.push(`${path}: keyword "${keyword}" is not allowed`);
  }

  const properties = schema.properties;
  if (schema.type === "object" || isNode(properties)) {
    if (schema.additionalProperties !== false) {
      violations.push(`${path}: additionalProperties must be false`);
    }
    const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
    const propertyNames = isNode(properties) ? Object.keys(properties) : [];
    for (const key of propertyNames) {
      if (!required.includes(key)) {
        violations.push(`${path}.${key}: property is missing from required`);
      }
    }
    for (const key of required) {
      if (!propertyNames.includes(key)) {
        violations.push(`${path}.${key}: required key has no matching property`);
      }
    }
  }

  for (const [key, value] of Object.entries(schema)) {
    if (key === "properties" && isNode(value)) {
      for (const [name, child] of Object.entries(value)) {
        violations.push(...findStrictViolations(child, `${path}.${name}`));
      }
    } else {
      violations.push(...findStrictViolations(value, `${path}.${key}`));
    }
  }
  return violations;
}
