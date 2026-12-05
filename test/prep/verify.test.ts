import { describe, expect, it } from "vitest";
import type { VerifyBank } from "../../src/lib/verify/bank.ts";
import { verifyStory, type VerifyStory } from "../../src/lib/verify/story.ts";

const bank: VerifyBank = {
  profile: {
    fullName: "Ana Putri",
    headline: null,
    summary: "7 years of web work.",
    location: null,
    email: null,
    phone: null,
    links: [],
  },
  items: [
    {
      id: "a",
      kind: "experience",
      isCurrent: false,
      title: "Frontend Engineer",
      org: "Acme",
      location: "Jakarta",
      startDate: "2021-03-01",
      endDate: "2023-01-01",
      tags: [],
      bullets: [{ id: "b1", text: "Cut load time by 30% for 5M users." }],
    },
    {
      id: "c",
      kind: "project",
      isCurrent: false,
      title: "Side project",
      org: null,
      location: null,
      startDate: null,
      endDate: null,
      tags: [],
      bullets: [{ id: "b2", text: "Served 90 shops." }],
    },
  ],
  skills: [],
};

const story = (result: string, extra: Partial<VerifyStory> = {}): VerifyStory => ({
  title: "Faster pages",
  situation: "",
  task: "",
  action: "",
  result,
  tags: [],
  ...extra,
});
const errors = (s: VerifyStory) => verifyStory(s, ["a"], bank).errors.join(" ");

describe("story check", () => {
  it("accepts figures from the linked item, however they are written, and its years", () => {
    expect(errors(story("In 2021 I cut load time by 30 % for 5,000,000 users."))).toBe("");
  });

  it.each([
    ["an invented figure", story("Cut load time by 40%."), "40%"],
    ["a figure from an item that is not linked", story("Helped 90 shops."), "90"],
    ["a figure only the profile summary has", story("After 7 years it worked."), "7"],
    ["a spelled-out figure", story("It saved twelve hours."), "12"],
    ["a figure in the title", story("Done.", { title: "50% faster" }), "50%"],
    ["a figure in a tag", story("Done.", { tags: ["99% uptime"] }), "99%"],
    ["a duration worked out", story("I did this for 2 years."), "2 years"],
  ])("refuses %s", (_, input, term) => {
    expect(errors(input)).toContain(term);
  });

  it.each(["per cent", "percent", "-percent", " percentage points", " per-cent", " pct"])(
    "reads a figure followed by '%s' as a percentage",
    (unit) => {
      const glued = unit.startsWith("-") || unit.startsWith(" ") ? unit : ` ${unit}`;
      // 30% is in the linked item; a bare 5M is too, but 5 million percent is not.
      expect(errors(story(`Cut load time by 30${glued}.`))).toBe("");
      expect(errors(story(`Cut load time by 2021${glued}.`))).toContain("2021%");
    },
  );

  it("warns about names and claims the bank does not have", () => {
    const { warnings } = verifyStory(
      story("Google adopted it and I became a senior lead."),
      ["a"],
      bank,
    );
    expect(warnings).toEqual(expect.arrayContaining(["Google", "senior"]));
  });
});
