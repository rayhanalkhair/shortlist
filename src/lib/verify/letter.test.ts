import { describe, expect, it } from "vitest";
import type { VerifyBank } from "./bank";
import { verifyLetter, type VerifyLetter } from "./letter";

const bank: VerifyBank = {
  profile: {
    fullName: "Ana Putri",
    headline: "Frontend Engineer",
    summary: "Engineer with 5 years on design systems.",
    location: "Jakarta",
    email: "ana@example.test",
    phone: null,
    links: [],
  },
  items: [
    {
      id: "item-1",
      kind: "experience",
      isCurrent: true,
      title: "Frontend Engineer",
      org: "Acme",
      location: "Jakarta",
      startDate: "2021-03-01",
      endDate: null,
      tags: [],
      bullets: [
        { id: "b-1", text: "Built a design system in React used by 4 teams." },
        { id: "b-2", text: "Cut the bundle size by 30%." },
      ],
    },
  ],
  skills: [{ name: "React" }, { name: "TypeScript" }],
};

const job = { title: "Senior Web Engineer", company: "Globex" };

const letter = (over: Partial<VerifyLetter> = {}): VerifyLetter => ({
  header: {
    fullName: "Ana Putri",
    email: "ana@example.test",
    phone: null,
    location: "Jakarta",
    links: [],
  },
  greeting: "Dear Hiring Manager,",
  paragraphs: [
    { text: "I am applying for the Web Engineer role at Globex.", sourceIds: [] },
    { text: "At Acme I built a design system in React used by 4 teams.", sourceIds: ["b-1"] },
  ],
  closing: "Thank you for your time. Sincerely,",
  ...over,
});
const paragraph = (text: string, sourceIds: string[] = ["b-1"]) =>
  letter({ paragraphs: [{ text, sourceIds }] });

describe("cover letter check", () => {
  it("passes a plain letter that names the job it is for", () => {
    expect(verifyLetter(letter(), bank, job)).toEqual({ errors: [], warnings: [] });
  });

  it("refuses a number the paragraph's sources do not back", () => {
    const { errors } = verifyLetter(
      paragraph("I built a design system used by 12 teams."),
      bank,
      job,
    );
    expect(errors).toEqual(["Paragraph 1 has a number your profile does not back: 12."]);
    // Another bullet's number is not this paragraph's.
    expect(verifyLetter(paragraph("I cut the bundle by 30%."), bank, job).errors).toHaveLength(1);
    expect(verifyLetter(paragraph("I cut the bundle by 30%.", ["b-2"]), bank, job).errors).toEqual(
      [],
    );
  });

  it("lets a cited entry back its bullets and years, and the profile summary back any paragraph", () => {
    const text = "Since 2021 I have cut the bundle by 30% for 4 teams.";
    expect(verifyLetter(paragraph(text, ["item-1"]), bank, job).errors).toEqual([]);
    expect(verifyLetter(paragraph("I have 5 years of this work.", []), bank, job).errors).toEqual(
      [],
    );
    expect(
      verifyLetter(paragraph("I have 8 years of this work.", []), bank, job).errors,
    ).toHaveLength(1);
  });

  it("refuses a source that is not in the profile", () => {
    const { errors } = verifyLetter(paragraph("I built tools.", ["gone"]), bank, job);
    expect(errors).toEqual(["Paragraph 1 points at something no longer in your profile."]);
  });

  it("takes no number from the greeting or closing", () => {
    expect(verifyLetter(letter({ closing: "With 10 years behind me," }), bank, job).errors).toEqual(
      ["The closing has a number your profile does not back: 10, 10 years."],
    );
  });

  it("warns on an invented employer, tool or rank", () => {
    const { warnings } = verifyLetter(
      paragraph("At Initech I built Kubernetes tooling as a Senior engineer."),
      bank,
      job,
    );
    expect(warnings).toEqual(["Initech", "Kubernetes", "Senior"]);
  });

  it("warns when the company being applied to is written up as a past employer", () => {
    for (const text of [
      "I worked at Globex on design systems.",
      "My time at Globex taught me design systems.",
      "At Globex, I built a design system.",
      "I built a design system at Globex.",
    ]) {
      expect(verifyLetter(paragraph(text), bank, job).warnings, text).toContain(
        "Globex as a past employer",
      );
    }
    for (const text of [
      "I would like to work at Globex.",
      "I am applying for the role at Globex.",
      "At Globex I would build design systems.",
    ]) {
      expect(verifyLetter(paragraph(text), bank, job).warnings, text).toEqual([]);
    }
  });

  it("does not read a number out of the company's own name", () => {
    const shop = { title: "Web Engineer", company: "7-Eleven" };
    expect(verifyLetter(paragraph("I want to join 7-Eleven.", []), bank, shop).errors).toEqual([]);
  });

  it("refuses a header that no longer matches the profile", () => {
    const stale = letter();
    stale.header.phone = "+62 812 9999";
    expect(verifyLetter(stale, bank, job).errors).toEqual([
      "Your profile details changed since this was written.",
    ]);
  });
});
