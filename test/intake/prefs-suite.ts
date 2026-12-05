import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSalary, PrefsInput } from "../../src/features/intake/prefs/schema.ts";
import { getPrefs, savePrefs } from "../../src/features/intake/prefs/service.ts";
import { user } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";

const INPUT = {
  targetTitles: [" Engineer ", "engineer", ""],
  locations: ["Jakarta"],
  remoteOk: true,
  minSalary: 25_000_000,
  minSalaryCurrency: "idr",
  excludeKeywords: [],
};

describe("preferences input", () => {
  it("trims, drops blanks and repeats, and upper-cases the currency", () => {
    expect(PrefsInput.parse(INPUT)).toMatchObject({
      targetTitles: ["engineer"],
      minSalaryCurrency: "IDR",
    });
  });

  it("reads a salary only when it is digits", () => {
    expect(parseSalary(" 25000000 ")).toBe(25_000_000);
    expect(parseSalary("")).toBeNull();
    for (const typed of ["25.000", "25.000.000", "25,000", "1e7", "0x10", "-1"]) {
      expect(parseSalary(typed), typed).toBeNaN();
    }
  });

  it("needs salary and currency together, and refuses bad values", () => {
    for (const bad of [
      { minSalary: null },
      { minSalaryCurrency: null },
      { minSalary: -1 },
      { minSalary: 1.5 },
      { minSalary: Number.NaN },
      { minSalaryCurrency: "rupiah" },
      { targetTitles: ["x".repeat(81)] },
      { locations: Array.from({ length: 31 }, (_, i) => String(i)) },
    ]) {
      expect(PrefsInput.safeParse({ ...INPUT, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

export function definePrefsSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`search preferences (${label})`, () => {
    let handle: TestDbHandle;
    beforeAll(async () => {
      handle = await setup();
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const newOwner = async (email: string) => {
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      return row.id;
    };

    it("keeps one row per owner, replaces it, and never shows another owner's", async () => {
      const owner = await newOwner("prefs1@example.test");
      const other = await newOwner("prefs2@example.test");
      await savePrefs(handle.db, owner, PrefsInput.parse(INPUT));
      expect(await getPrefs(handle.db, owner)).toMatchObject({ minSalary: 25_000_000 });
      await savePrefs(
        handle.db,
        owner,
        PrefsInput.parse({ ...INPUT, minSalary: null, minSalaryCurrency: null }),
      );
      expect(await getPrefs(handle.db, owner)).toMatchObject({ minSalary: null, remoteOk: true });
      expect(await getPrefs(handle.db, other)).toMatchObject({ targetTitles: [], remoteOk: false });
    });
  });
}
