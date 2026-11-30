import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_ROUTES,
  checkActionSource,
  checkRouteSource,
  routePathOf,
  type Finding,
} from "./sweep";

const SRC = join(process.cwd(), "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry) && !/\.test\.(ts|tsx|js|jsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const files = walk(SRC).map((f) => ({
  path: relative(process.cwd(), f).split(sep).join("/"),
  source: readFileSync(f, "utf8"),
}));

const fmt = (findings: Finding[]) => findings.map((f) => `${f.file}: ${f.name}: ${f.reason}`);

describe("auth sweep over the real source tree", () => {
  it("every Server Action is built with ownerAction", () => {
    const findings = files.flatMap((f) => checkActionSource(f.path, f.source));
    expect(fmt(findings)).toEqual([]);
  });

  it("every route handler is wrapped in withOwner or is an allowlisted public route", () => {
    const findings = files.flatMap((f) => checkRouteSource(f.path, f.source));
    expect(fmt(findings)).toEqual([]);
  });

  it("every allowlisted public route still exists (no stale allowlist entries)", () => {
    const existing = new Set(
      files.filter((f) => /(^|\/)route\.[jt]sx?$/.test(f.path)).map((f) => routePathOf(f.path)),
    );
    const stale = Object.keys(PUBLIC_ROUTES).filter((p) => !existing.has(p));
    expect(stale).toEqual([]);
  });

  it("every public route names the mechanism that protects it", () => {
    for (const [route, entry] of Object.entries(PUBLIC_ROUTES)) {
      expect(entry.mechanism.trim().length, route).toBeGreaterThan(0);
      expect(entry.verbs.length, route).toBeGreaterThan(0);
    }
  });
});

describe("checkActionSource (finds unwrapped actions)", () => {
  const IMPORT = `import { ownerAction } from "@/lib/auth/guard";\n`;
  const check = (source: string) => checkActionSource("src/features/x/actions.ts", source);

  it("passes actions built with ownerAction", () => {
    const src = `"use server";\n${IMPORT}export const save = ownerAction(schema, async () => ok(1));\n`;
    expect(check(src)).toEqual([]);
  });

  it("finds an exported async function declaration", () => {
    const src = `"use server";\n${IMPORT}export async function save() { return 1; }\n`;
    expect(check(src)).toHaveLength(1);
  });

  it("finds an exported arrow function that skips ownerAction", () => {
    const src = `"use server";\n${IMPORT}export const save = async () => 1;\n`;
    expect(check(src)).toHaveLength(1);
  });

  it("finds one bad export among good ones", () => {
    const src =
      `"use server";\n${IMPORT}export const a = ownerAction(s, async () => ok(1));\n` +
      `export const b = async () => 1;\n`;
    expect(check(src).map((f) => f.name)).toEqual(["b"]);
  });

  it("finds a default export", () => {
    const src = `"use server";\n${IMPORT}export default async function save() {}\n`;
    expect(check(src)).toHaveLength(1);
  });

  it("finds re-exports it cannot verify", () => {
    expect(check(`"use server";\nexport { save } from "./other";\n`)).toHaveLength(1);
    expect(check(`"use server";\nexport * from "./other";\n`)).toHaveLength(1);
  });

  it("finds an ownerAction that is not the one from the guard module", () => {
    const src =
      `"use server";\nimport { ownerAction } from "./fake";\n` +
      `export const save = ownerAction(s, async () => ok(1));\n`;
    expect(check(src)).toHaveLength(1);
  });

  it("covers a JavaScript file that declares use server", () => {
    const src = `"use server";\nexport async function save() { return 1; }\n`;
    expect(checkActionSource("src/features/x/actions.js", src)).toHaveLength(1);
  });

  it("finds an inline use-server action inside a component file", () => {
    const src = `export function Form() {\n  async function go() {\n    "use server";\n  }\n  return null;\n}\n`;
    expect(checkActionSource("src/app/form.tsx", src)).toHaveLength(1);
  });

  it("ignores type exports and files without a use-server directive", () => {
    const withTypes = `"use server";\n${IMPORT}export type T = number;\nexport interface I {}\nexport const a = ownerAction(s, async () => ok(1));\n`;
    expect(check(withTypes)).toEqual([]);
    expect(check(`export async function helper() { return 1; }\n`)).toEqual([]);
  });
});

describe("checkRouteSource (finds unwrapped route handlers)", () => {
  const IMPORT = `import { withOwner } from "@/lib/auth/guard";\n`;
  const check = (path: string, source: string) => checkRouteSource(path, source);

  it("passes a handler wrapped in withOwner", () => {
    const src = `${IMPORT}export const GET = withOwner(async () => Response.json({}));\n`;
    expect(check("src/app/api/things/route.ts", src)).toEqual([]);
  });

  it("finds an unwrapped handler on a route that is not allowlisted", () => {
    const src = `export function GET() { return Response.json({}); }\n`;
    expect(check("src/app/api/things/route.ts", src)).toHaveLength(1);
    expect(
      check("src/app/api/things/route.ts", `export const POST = async () => new Response();\n`),
    ).toHaveLength(1);
  });

  it("allows an unwrapped handler on an allowlisted public route", () => {
    const src = `export function GET() { return Response.json({ ok: true }); }\n`;
    expect(check("src/app/api/health/route.ts", src)).toEqual([]);
  });

  it("finds a verb that is not on the route's allowlisted verbs", () => {
    const src =
      `export function GET() { return Response.json({ ok: true }); }\n` +
      `export function POST() { return Response.json({}); }\n`;
    expect(check("src/app/api/health/route.ts", src).map((f) => f.name)).toEqual(["POST"]);
  });

  it("covers JavaScript route files and a route at the app root", () => {
    const bad = `export async function GET() { return new Response(); }\n`;
    expect(check("src/app/api/things/route.js", bad)).toHaveLength(1);
    expect(check("src/app/api/things/route.jsx", bad)).toHaveLength(1);
    expect(check("src/app/route.ts", bad)).toHaveLength(1);
    expect(check("src/app/(group)/route.tsx", bad)).toHaveLength(1);
  });

  it("finds a withOwner that is not the one from the guard module", () => {
    const src = `import { withOwner } from "./fake";\nexport const GET = withOwner(async () => new Response());\n`;
    expect(check("src/app/api/things/route.ts", src)).toHaveLength(1);
  });

  it("ignores non-route files and non-handler exports", () => {
    expect(check("src/app/api/things/helper.ts", `export function GET() {}\n`)).toEqual([]);
    expect(
      check("src/app/api/things/route.ts", `export const dynamic = "force-dynamic";\n`),
    ).toEqual([]);
  });
});

describe("routePathOf", () => {
  it("derives the URL path from the file path", () => {
    expect(routePathOf("src/app/api/health/route.ts")).toBe("/api/health");
    expect(routePathOf("src/app/api/auth/[...all]/route.ts")).toBe("/api/auth/[...all]");
    expect(routePathOf("src/app/(app)/x/route.ts")).toBe("/x");
    expect(routePathOf("src/app/route.ts")).toBe("/");
    expect(routePathOf("src/app/api/x/route.js")).toBe("/api/x");
  });
});
