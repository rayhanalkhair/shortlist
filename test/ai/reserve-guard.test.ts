import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `insertPending` writes the pending ai_calls row WITHOUT checking quota. Only `reserveWithQuota`
 * (src/lib/ai/quota.ts) may call it, inside its lock-and-check transaction. Any other caller would
 * be a quota bypass.
 */
const ALLOWED = ["src/lib/ai/calls.ts", "src/lib/ai/quota.ts"];

export function findInsertPendingUse(path: string, source: string): boolean {
  const p = path.split(sep).join("/");
  return !ALLOWED.includes(p) && /\binsertPending\b/.test(source);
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

describe("quota bypass guard", () => {
  it("nothing but the quota guard references insertPending", () => {
    const offenders = ["src", "scripts"].flatMap((root) =>
      walk(join(process.cwd(), root))
        .map((file) => ({ rel: relative(process.cwd(), file), source: readFileSync(file, "utf8") }))
        .filter((f) => findInsertPendingUse(f.rel, f.source))
        .map((f) => f.rel),
    );
    expect(offenders).toEqual([]);
  });

  it("catches a feature module that tries to insert a pending row itself", () => {
    expect(
      findInsertPendingUse(
        "src/features/jobs/service.ts",
        `import { insertPending } from "@/lib/ai/calls";`,
      ),
    ).toBe(true);
  });

  it("allows the guard and the module that defines it", () => {
    expect(findInsertPendingUse("src/lib/ai/quota.ts", "insertPending(tx)")).toBe(false);
    expect(findInsertPendingUse("src/lib/ai/calls.ts", "export async function insertPending")).toBe(
      false,
    );
  });

  it("does not trip on similar names", () => {
    expect(findInsertPendingUse("src/lib/x.ts", "const insertPendingLater = 1;")).toBe(false);
  });
});
