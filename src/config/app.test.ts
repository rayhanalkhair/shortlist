import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { APP } from "./app";

const ROOT = process.cwd();
const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".rotor",
  "docs",
  "drizzle",
  "coverage",
]);
const SCAN_EXT = /\.(ts|tsx|js|mjs|json|css|md|yml|yaml)$/;
const ALLOWED = new Set([
  join("src", "config", "app.ts"),
  join("src", "config", "app.test.ts"),
  "package.json",
  "pnpm-lock.yaml",
  // The README is for people reading the repository, so it names the project.
  "README.md",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (SCAN_EXT.test(entry)) out.push(full);
  }
  return out;
}

describe("APP config", () => {
  it("exposes a non-empty name", () => {
    expect(APP.name.length).toBeGreaterThan(0);
  });

  it("is the only place the app name appears in source", () => {
    const offenders = walk(ROOT)
      .map((f) => relative(ROOT, f))
      .filter((f) => !ALLOWED.has(f.split(sep).join(sep)))
      .filter((f) =>
        readFileSync(join(ROOT, f), "utf8").toLowerCase().includes(APP.name.toLowerCase()),
      );
    expect(offenders).toEqual([]);
  });
});
