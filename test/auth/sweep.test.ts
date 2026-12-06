import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_ACTIONS,
  PUBLIC_PAGES,
  PUBLIC_ROUTES,
  checkActionSource,
  checkPageSources,
  checkRouteSource,
  pagePathOf,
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
      expect(entry.mechanism.length, route).toBeGreaterThan(0);
      expect(entry.why.trim().length, route).toBeGreaterThan(0);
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

describe("public routes that rely on a secret", () => {
  const allow = {
    "/api/hook": { verbs: ["POST"], mechanism: "hmac" as const, why: "signed" },
  };
  const check = (source: string) => checkRouteSource("src/app/api/hook/route.ts", source, allow);
  const handler = `export function POST(req) { return new Response(); }
`;

  it("finds a route that never calls the secret check", () => {
    expect(check(handler)).toHaveLength(1);
    expect(
      check(`import { safeEqual } from "@/lib/auth/secrets";
${handler}`),
    ).toHaveLength(1);
  });

  it("finds a check of the same name from another module", () => {
    const src = `import { safeEqual } from "./fake";
export function POST() { safeEqual("a", "b"); return new Response(); }
`;
    expect(check(src)).toHaveLength(1);
  });

  it("accepts a route that calls the check", () => {
    const src = `import { safeEqual } from "@/lib/auth/secrets";
export function POST() { safeEqual("a", "b"); return new Response(); }
`;
    expect(check(src)).toEqual([]);
  });

  it("still refuses a route that is not listed", () => {
    expect(checkRouteSource("src/app/api/other/route.ts", handler, allow)).toHaveLength(1);
  });
});

describe("auth sweep over pages (Server Components)", () => {
  it("every page under src/app is owner-checked or an allowlisted public page", () => {
    expect(fmt(checkPageSources(files))).toEqual([]);
  });

  it("every allowlisted public page still exists and names its reason", () => {
    const pages = new Set(
      files.filter((f) => /(^|\/)page\.[jt]sx?$/.test(f.path)).map((f) => pagePathOf(f.path)),
    );
    expect(Object.keys(PUBLIC_PAGES).filter((p) => !pages.has(p))).toEqual([]);
    for (const [page, reason] of Object.entries(PUBLIC_PAGES)) {
      expect(reason.trim().length, page).toBeGreaterThan(0);
    }
  });
});

describe("checkPageSources (finds unguarded pages)", () => {
  const GUARD = `import { requireOwner } from "@/lib/auth/guard";\n`;
  const good =
    `${GUARD}export default async function Page() {\n` +
    `  const owner = await requireOwner();\n  if (!owner.ok) redirect("/sign-in");\n  return null;\n}\n`;
  const page = (path: string, source: string) => ({ path, source });
  const check = (...f: { path: string; source: string }[]) => checkPageSources(f);

  it("passes a page that calls requireOwner and checks the result", () => {
    expect(check(page("src/app/(app)/profile/page.tsx", good))).toEqual([]);
  });

  it("finds a page that never calls requireOwner", () => {
    const src = `export default function Page() { return null; }\n`;
    expect(check(page("src/app/(app)/profile/page.tsx", src))).toHaveLength(1);
  });

  it("does not let a guarding layout cover a page (layouts do not re-run on navigation)", () => {
    const src = `export default function Page() { return null; }\n`;
    expect(
      check(
        page("src/app/(app)/layout.tsx", good),
        page("src/app/(app)/profile/import/page.tsx", src),
      ),
    ).toHaveLength(1);
  });

  it("finds an unguarded layout, default or template inside the group", () => {
    const src = `export default function X() { return null; }\n`;
    for (const name of ["layout", "default", "template"]) {
      expect(check(page(`src/app/(app)/jobs/${name}.tsx`, src)), name).toHaveLength(1);
    }
  });

  it("finds a metadata route file, which serves requests without being a route.ts", () => {
    const src = `export default function Image() { return null; }\n`;
    expect(check(page("src/app/(app)/profile/opengraph-image.tsx", src))).toHaveLength(1);
    expect(check(page("src/app/sitemap.ts", src))).toHaveLength(1);
  });

  it("does not accept a layout in a sibling folder", () => {
    const src = `export default function Page() { return null; }\n`;
    expect(
      check(
        page("src/app/(app)/jobs/layout.tsx", good),
        page("src/app/(app)/profile/page.tsx", src),
      ),
    ).toHaveLength(1);
  });

  it("finds a layout that calls requireOwner without checking the result", () => {
    const lazy = `${GUARD}export default async function L() { await requireOwner(); return null; }\n`;
    const src = `export default function Page() { return null; }\n`;
    expect(
      check(page("src/app/(app)/layout.tsx", lazy), page("src/app/(app)/profile/page.tsx", src)),
    ).toHaveLength(2);
  });

  it("finds a page that stores the guard result but never looks at it", () => {
    const unused = `${GUARD}export default async function P() { const owner = await requireOwner(); return owner && null; }\n`;
    expect(check(page("src/app/(app)/profile/page.tsx", unused))).toHaveLength(1);
  });

  it("finds a requireOwner that is not the one from the guard module", () => {
    const fake = `import { requireOwner } from "./fake";\nexport default async function P() { const o = await requireOwner(); if (!o.ok) return null; return null; }\n`;
    expect(check(page("src/app/(app)/profile/page.tsx", fake))).toHaveLength(1);
  });

  it("finds a client component page, which cannot call the server guard", () => {
    const client = `"use client";\n${good}`;
    expect(check(page("src/app/(app)/profile/page.tsx", client))).toHaveLength(1);
  });

  it("finds a public page that is not on the allowlist, and accepts the allowlisted ones", () => {
    const src = `export default function Page() { return null; }\n`;
    expect(check(page("src/app/other/page.tsx", src))).toHaveLength(1);
    expect(check(page("src/app/sign-in/page.tsx", src))).toEqual([]);
  });

  it("derives the page path", () => {
    expect(pagePathOf("src/app/(app)/profile/page.tsx")).toBe("/profile");
    expect(pagePathOf("src/app/page.tsx")).toBe("/");
    expect(pagePathOf("src/app/sign-in/page.tsx")).toBe("/sign-in");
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

describe("public Server Actions", () => {
  const FILE = "src/features/share/actions.ts";
  const IMPORT = `import { guestAction } from "@/features/share/guest-action";\n`;
  const names = (file: string, source: string) =>
    checkActionSource(file, source).map((f) => f.name);

  it("allows only the one guest action, and it still exists", () => {
    expect(Object.keys(PUBLIC_ACTIONS)).toEqual([FILE]);
    expect(Object.keys(PUBLIC_ACTIONS[FILE] ?? {})).toEqual(["submitGuestReview"]);
    const source = files.find((f) => f.path === FILE)?.source ?? "";
    expect(source).toContain("export const submitGuestReview = guestAction(");
  });

  it("refuses guestAction anywhere else, under another name, or from another module", () => {
    const good = `"use server";\n${IMPORT}export const submitGuestReview = guestAction(s, h);\n`;
    expect(names(FILE, good)).toEqual([]);
    expect(names("src/features/jobs/actions.ts", good)).toEqual(["submitGuestReview"]);
    expect(names(FILE, `${good}export const wipe = guestAction(s, h);\n`)).toEqual(["wipe"]);
    expect(names(FILE, good.replace("@/features/share/guest-action", "./local"))).toEqual([
      "guestAction",
    ]);
    const bare = `"use server";\nexport const submitGuestReview = async () => 1;\n`;
    expect(names(FILE, bare)).toEqual(["submitGuestReview"]);
  });
});

describe("the public reviewer page", () => {
  const reachable = files.filter(
    (f) => f.path.startsWith("src/app/r/") || f.path.startsWith("src/features/share/ui/view/"),
  );

  it("is on the public-page allowlist and exists", () => {
    expect(Object.keys(PUBLIC_PAGES)).toContain("/r/[token]");
    expect(reachable.map((f) => f.path)).toContain("src/app/r/[token]/page.tsx");
  });

  it("reads data only through the share service", () => {
    const allowed =
      /^@\/(lib\/db$|config\/app$|features\/share\/|features\/resumes\/format$|components\/)/;
    for (const file of reachable) {
      const imports = [...file.source.matchAll(/from "(@\/[^"]+)"/g)].map((m) => m[1] ?? "");
      expect(
        imports.filter((i) => !allowed.test(i)),
        file.path,
      ).toEqual([]);
      expect(file.source, file.path).not.toMatch(/\.select\(|\.from\(|schema\/index/);
    }
  });
});

describe("voice routes (phase 12)", () => {
  const VOICE = [
    "src/app/api/mock/[sessionId]/audio/route.ts",
    "src/app/api/mock/[sessionId]/tts/route.ts",
  ];

  it("exist, are owner-only and are not on the public allowlist", () => {
    for (const path of VOICE) {
      const file = files.find((f) => f.path === path);
      expect(file, path).toBeDefined();
      expect(checkRouteSource(path, file?.source ?? "")).toEqual([]);
      expect(file?.source, path).toMatch(/export const POST = withOwner</);
      expect(Object.keys(PUBLIC_ROUTES), path).not.toContain(routePathOf(path));
    }
  });

  it("are caught if the owner wrapper is removed", () => {
    for (const path of VOICE) {
      const source = (files.find((f) => f.path === path)?.source ?? "").replace(
        /export const POST = withOwner</,
        "export const POST = <",
      );
      expect(checkRouteSource(path, source), path).toHaveLength(1);
    }
  });
});
