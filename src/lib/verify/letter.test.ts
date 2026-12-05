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
        "how Globex is mentioned",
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

  const warningsFor = (text: string, company = "Globex", from: VerifyBank = bank) =>
    verifyLetter(paragraph(text), from, { title: "Web Engineer", company }).warnings;
  const MENTION = "how Globex is mentioned";

  it("warns on any mention of the company that is not an application phrasing", () => {
    for (const text of [
      "I was an engineer at Globex.",
      "I was at Globex before.",
      "I have been at Globex since 2021.",
      "I joined Globex as an engineer and built its design system.",
      "Globex hired me to build its design system.",
      "As a Globex engineer, I built a design system.",
      "My Globex experience taught me design systems.",
      "At Globex, my team and I built a design system.",
      "I worked for the Globex design team.",
      "I used to work at Globex.",
    ]) {
      expect(warningsFor(text), text).toContain(MENTION);
    }
    expect(warningsFor("I worked at Globex.", "PT Globex Indonesia")).toContain(
      "how PT Globex Indonesia is mentioned",
    );
  });

  it("judges a past employer by the profile's employers, not by any word in it", () => {
    const named = structuredClone(bank);
    named.items[0]?.bullets.push({ id: "b-3", text: "Audited pages with Google Lighthouse." });
    expect(warningsFor("I worked at Google on design systems.", "Google", named)).toContain(
      "how Google is mentioned",
    );
    expect(warningsFor("At Acme, I built a design system.", "Acme")).toEqual([]);
  });

  it("checks claims put into the greeting or closing", () => {
    for (const over of [
      { greeting: "As your former manager," },
      { closing: "As a former Talent Acquisition Manager," },
      { greeting: "As your former colleague at globex," },
      { greeting: "Dear team, it was great working with you at Globex," },
    ]) {
      expect(verifyLetter(letter(over), bank, job).warnings, JSON.stringify(over)).not.toEqual([]);
    }
  });

  it("does not let the company name or the title launder a figure or a name", () => {
    const errors = (text: string, over: { title?: string; company: string }) =>
      verifyLetter(paragraph(text), bank, { title: "Web Engineer", ...over }).errors;
    expect(errors("I grew the product to 3M users.", { company: "3M" })).toHaveLength(1);
    expect(errors("I have shipped 100 releases.", { company: "100" })).toHaveLength(1);
    const numbered = { title: "Software Engineer 2 (6-month contract)", company: "Globex" };
    expect(
      errors("I am applying for the Software Engineer 2 (6-month contract) role.", numbered),
    ).toEqual([]);
    const injected = { title: "Software Engineer (ex-Google search team)", company: "Globex" };
    expect(
      verifyLetter(paragraph("I worked at Google on search."), bank, injected).warnings,
    ).toContain("Google");
    const cleared = { title: "Security Clearance Engineer", company: "Globex" };
    expect(verifyLetter(paragraph("I have Security Clearance."), bank, cleared).warnings).toContain(
      "Security",
    );
  });

  it("catches durations and magnitudes written in words", () => {
    for (const text of ["I have one year of experience.", "I have over a year behind me."]) {
      expect(verifyLetter(paragraph(text), bank, job).errors, text).toHaveLength(1);
    }
    for (const text of [
      "I have a decade of experience.",
      "I have several years of experience.",
      "My work was twofold better.",
      "I made it twice as fast.",
      "I cut load time in half.",
    ]) {
      expect(verifyLetter(paragraph(text), bank, job).warnings, text).not.toEqual([]);
    }
  });

  it("passes an ordinary honest letter without a single warning", () => {
    const honest = letter({
      greeting: "Good morning Globex Hiring Managers,",
      paragraphs: [
        { text: "I am applying for the Senior Web Engineer position at Globex.", sourceIds: [] },
        {
          text: "Moreover, at Acme I built a design system in React. Additionally, I cut the bundle size by 30%. Today I still maintain it.",
          sourceIds: ["b-1", "b-2"],
        },
        {
          text: "Because I enjoy this work, I would like to join Globex. Throughout March I am available. Overall, I would welcome the chance to help Globex.",
          sourceIds: [],
        },
      ],
      closing: "Thank you for your time. Many thanks,",
    });
    expect(verifyLetter(honest, bank, job)).toEqual({ errors: [], warnings: [] });
    expect(verifyLetter(letter({ closing: "Cheers," }), bank, job).warnings).toEqual([]);
    expect(verifyLetter(letter({ greeting: "Hi team," }), bank, job).warnings).toEqual([]);
  });
});
