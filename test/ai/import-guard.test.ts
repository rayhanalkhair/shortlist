import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `createAiClient` (src/lib/ai/client.ts) is the only place allowed to build adapters, because it is
 * where the quota guard attaches. Nothing else may import an adapter module.
 */
const ALLOWED = ["src/lib/ai/client.ts"];
const ALLOWED_DIR = "src/lib/ai/adapters/";
const ADAPTER_IMPORT = /(?:from\s+|import\s*\(\s*)["'][^"']*\/adapters(?:\/[^"']*)?["']/g;

export function findAdapterImports(path: string, source: string): string[] {
  const p = path.split(sep).join("/");
  if (ALLOWED.includes(p) || p.startsWith(ALLOWED_DIR)) return [];
  return source.match(ADAPTER_IMPORT) ?? [];
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|mjs)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

/** Calling the provider's API directly would skip the adapter, and with it the quota guard. */
const PROVIDER_HOST = /api\.groq\.com/;
const PROVIDER_HOST_ALLOWED = [
  "src/lib/ai/adapters/groq.ts",
  "scripts/smoke-groq.ts",
  "scripts/smoke-audio.ts",
];

export function findDirectProviderUse(path: string, source: string): boolean {
  const p = path.split(sep).join("/");
  return !PROVIDER_HOST_ALLOWED.includes(p) && PROVIDER_HOST.test(source);
}

describe("direct provider call guard", () => {
  it("no production module names the provider's API host except the adapter and the manual smoke script", () => {
    const offenders = ["src", "scripts"].flatMap((root) =>
      walk(join(process.cwd(), root))
        .map((file) => ({ rel: relative(process.cwd(), file), source: readFileSync(file, "utf8") }))
        .filter((f) => findDirectProviderUse(f.rel, f.source))
        .map((f) => f.rel),
    );
    expect(offenders).toEqual([]);
  });

  it("catches a feature module that calls the provider with fetch", () => {
    expect(
      findDirectProviderUse(
        "src/features/jobs/service.ts",
        `await fetch("https://api.groq.com/openai/v1/chat/completions")`,
      ),
    ).toBe(true);
  });

  it("allows the adapter and the smoke script", () => {
    expect(findDirectProviderUse("src/lib/ai/adapters/groq.ts", "https://api.groq.com")).toBe(
      false,
    );
    expect(findDirectProviderUse("scripts/smoke-groq.ts", "https://api.groq.com")).toBe(false);
  });
});

describe("adapter import guard", () => {
  it("no production module imports an adapter except the createAiClient factory", () => {
    const offenders = ["src", "scripts"].flatMap((root) =>
      walk(join(process.cwd(), root)).flatMap((file) => {
        const rel = relative(process.cwd(), file);
        return findAdapterImports(rel, readFileSync(file, "utf8")).map((m) => `${rel}: ${m}`);
      }),
    );
    expect(offenders).toEqual([]);
  });

  it("finds a direct adapter import in a feature module", () => {
    const src = `import { createGroqAdapter } from "@/lib/ai/adapters/groq";\n`;
    expect(findAdapterImports("src/features/jobs/service.ts", src)).toHaveLength(1);
  });

  it("finds a relative import and a dynamic import", () => {
    expect(
      findAdapterImports("src/lib/x.ts", `import { a } from "../ai/adapters/fake";\n`),
    ).toHaveLength(1);
    expect(
      findAdapterImports("src/lib/x.ts", `const m = await import("@/lib/ai/adapters/groq");\n`),
    ).toHaveLength(1);
  });

  it("allows the factory and the adapter folder itself", () => {
    const src = `import { createGroqAdapter } from "./adapters/groq";\n`;
    expect(findAdapterImports("src/lib/ai/client.ts", src)).toEqual([]);
    expect(
      findAdapterImports("src/lib/ai/adapters/fake.ts", `import { x } from "./fixtures";\n`),
    ).toEqual([]);
  });

  it("does not flag unrelated imports", () => {
    expect(
      findAdapterImports(
        "src/lib/x.ts",
        `import { z } from "zod";\nimport a from "./adapter-like";\n`,
      ),
    ).toEqual([]);
  });
});
