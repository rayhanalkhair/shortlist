import { describe, expect, it } from "vitest";
import type { ResumeDoc } from "./schema";
import { numbersIn, verifyResume, type VerifyBank } from "./verify";

const ITEM_A = "11111111-1111-4111-8111-111111111111";
const ITEM_B = "22222222-2222-4222-8222-222222222222";
const BULLET_A1 = "33333333-3333-4333-8333-333333333333";
const BULLET_A2 = "44444444-4444-4444-8444-444444444444";
const BULLET_B1 = "55555555-5555-4555-8555-555555555555";

const bank: VerifyBank = {
  profile: {
    fullName: "Ana Putri",
    headline: "Frontend Engineer",
    summary: "Engineer who cares about design systems.",
    location: "Jakarta",
    email: "ana99@example.test",
    phone: "+62 812 7777",
    links: [],
  },
  items: [
    {
      id: ITEM_A,
      title: "Frontend Engineer",
      org: "Acme",
      location: "Jakarta",
      startDate: "2021-03-01",
      endDate: null,
      tags: ["TypeScript"],
      bullets: [
        { id: BULLET_A1, text: "Built a design system in React used by 5,000,000 people." },
        { id: BULLET_A2, text: "Cut build time by 10 % across 12 services." },
      ],
    },
    {
      id: ITEM_B,
      title: "Intern",
      org: "Beta",
      location: null,
      startDate: "2019-01-01",
      endDate: "2019-06-01",
      tags: [],
      bullets: [{ id: BULLET_B1, text: "Wrote 300 tests." }],
    },
  ],
  skills: [{ name: "React" }, { name: "TypeScript" }],
};

interface Over {
  text?: string;
  sources?: string[];
  itemId?: string;
  summary?: string;
  skills?: string[];
}

const doc = (over: Over = {}): ResumeDoc => ({
  header: {
    fullName: "Ana Putri",
    headline: "Frontend Engineer",
    email: null,
    phone: null,
    location: null,
    links: [],
  },
  summary: over.summary ?? "Frontend engineer with a design systems background.",
  sections: [
    {
      kind: "experience",
      items: [
        {
          sourceItemId: over.itemId ?? ITEM_A,
          title: "Frontend Engineer",
          org: "Acme",
          location: null,
          startDate: "2021-03-01",
          endDate: null,
          isCurrent: true,
          bullets: [
            {
              text: over.text ?? "Built a design system in React.",
              sourceBulletIds: over.sources ?? [BULLET_A1],
            },
          ],
        },
      ],
    },
  ],
  skills: over.skills ?? ["React"],
});

const check = (over: Over = {}) => verifyResume(doc(over), bank);

describe("hard fails (nothing is saved)", () => {
  it("passes a faithful resume", () => {
    expect(check()).toEqual({ errors: [], warnings: [] });
  });

  it("refuses an item that is not in the bank", () => {
    expect(check({ itemId: "99999999-9999-4999-8999-999999999999" }).errors).toHaveLength(1);
  });

  it("refuses a bullet source from another item", () => {
    expect(check({ sources: [BULLET_B1] }).errors).toHaveLength(1);
  });

  it("refuses a bullet with no source", () => {
    expect(check({ sources: [] }).errors).toHaveLength(1);
  });

  it("refuses a skill that is not in the bank, whatever its case otherwise", () => {
    expect(check({ skills: ["react", "TYPESCRIPT"] }).errors).toEqual([]);
    expect(check({ skills: ["React", "Kubernetes"] }).errors[0]).toContain("Kubernetes");
  });

  it.each([
    ["Served 5M people with a design system.", [BULLET_A1]],
    ["Served 5 million people with a design system.", [BULLET_A1]],
    ["Served 5,000,000. people with a design system.", [BULLET_A1]],
    ["Cut build time by 10% across twelve services.", [BULLET_A2]],
  ])("accepts the same number written differently: %s", (text, sources) => {
    expect(check({ text, sources }).errors).toEqual([]);
  });

  it.each([
    ["Cut build time by 20%.", [BULLET_A2]],
    ["Cut build time across 10 services.", [BULLET_A2]], // 10% is not a count of 10
    ["Cut build time by 12%.", [BULLET_A2]], // a count of 12 is not 12%
    ["Cut build time by 1.2 across services.", [BULLET_A2]], // a decimal is not 12
    ["Sped builds up 3x.", [BULLET_A2]],
    ["Served 5K people.", [BULLET_A1]],
    ["Cut build time by twenty percent.", [BULLET_A2]],
    ["Led five engineers.", [BULLET_A1]],
    ["Cut build time by １５%.", [BULLET_A2]], // full-width digits
    ["Saved USD500 monthly.", [BULLET_A2]],
    ["Wrote 300 tests.", [BULLET_A1]], // another item's number
  ])("refuses a number its sources do not have: %s", (text, sources) => {
    expect(check({ text, sources }).errors).toHaveLength(1);
  });

  it("takes summary numbers from the whole bank", () => {
    expect(check({ summary: "Wrote 300 tests since 2019." }).errors).toEqual([]);
    expect(check({ summary: "Has 5 years of experience." }).errors).toHaveLength(1);
  });

  it("does not let phone numbers, emails or months back a number in the summary", () => {
    for (const summary of ["Led 812 engineers.", "Led 99 engineers.", "Led 3 teams."]) {
      expect(check({ summary }).errors, summary).toHaveLength(1);
    }
  });
});

describe("warnings (freezing needs each one acknowledged)", () => {
  it.each([
    ["Built a design system in React for Google.", "Google"],
    ["Google adopted the design system.", "Google"],
    ["Built a design system on kubernetes.", "kubernetes"],
    ["Built a design system with GraphQL.", "GraphQL"],
    ["Built a design system on AWS S3.", "AWS"],
  ])("flags a term the bank never mentions: %s", (text, term) => {
    const found = check({ text });
    expect(found.errors).toEqual([]);
    expect(found.warnings).toContain(term);
  });

  it("does not flag a plain rephrase", () => {
    for (const text of [
      "Developed a design system with React.",
      "Created reusable design systems. Shipped them in React.",
      "Designed the system. Responsible for its upkeep.",
      "Led TypeScript work at Acme in Jakarta.",
    ]) {
      expect(check({ text }), text).toEqual({ errors: [], warnings: [] });
    }
  });

  it("reads the summary too and lists each term once", () => {
    const found = check({ summary: "Engineer from Google.", text: "Built it for Google." });
    expect(found.warnings).toEqual(["Google"]);
  });
});

describe("numbersIn", () => {
  it("normalises separators, suffixes, percentages and words", () => {
    expect(numbersIn("20.000.000, 1.5k, 10 %, 3x, twenty-five")).toEqual([
      "20000000",
      "1500",
      "10%",
      "3x",
      "25",
    ]);
  });

  it("leaves digits inside names alone", () => {
    expect(numbersIn("S3, OAuth2, ES2020 and i18n")).toEqual([]);
  });
});
