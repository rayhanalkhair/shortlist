import { describe, expect, it } from "vitest";
import type { VerifyBank } from "./bank";
import { verifyWhy, type WhyJob } from "./why";

const bank: VerifyBank = {
  profile: {
    fullName: "Ana Putri",
    headline: "Frontend Engineer",
    summary: null,
    location: null,
    email: null,
    phone: null,
    links: [],
  },
  items: [
    {
      id: "i-a",
      kind: "experience",
      isCurrent: true,
      title: "Frontend Engineer",
      org: "Initech",
      location: null,
      startDate: "2021-03-01",
      endDate: null,
      tags: [],
      bullets: [{ id: "b-a", text: "Built a design system in React for 40 screens." }],
    },
    {
      id: "i-b",
      kind: "project",
      isCurrent: false,
      title: "Side project",
      org: null,
      location: null,
      startDate: null,
      endDate: null,
      tags: [],
      bullets: [{ id: "b-b", text: "Cut load time by 30%." }],
    },
  ],
  skills: [{ name: "React" }],
};

const job: WhyJob = {
  title: "Frontend Engineer",
  company: "Acme",
  rawText:
    "Frontend Engineer at Acme. Acme serves 2 million shoppers. We ask for 5+ years of React. You will build the GraphQL storefront.",
};

const check = (text: string, sourceIds: string[] | null = null) =>
  verifyWhy(text, bank, job, sourceIds);

describe("why-company and why-role check", () => {
  it.each([
    "I have 5 years of React.",
    "I have 5+ years of experience with React.",
    "With 5 years of React, your team gets a fast start.",
    "Having 5+ years of React, I fit the role.",
    "Your team asks for 5 years of React, and I have 5 years.",
    "I have served 2 million shoppers.",
    "Over 5 years the role has been my aim.",
    "Built for 2 million shoppers, your kind of product is familiar.",
  ])("never lets the post back a claim about me: %s", (text) => {
    expect(check(text).errors).toHaveLength(1);
  });

  it.each([
    "Acme serves 2 million shoppers.",
    "Your post asks for 5+ years of React.",
    "The role asks for 5+ years of React.",
  ])("lets the post back a fact about the company: %s", (text) => {
    expect(check(text)).toEqual({ errors: [], warnings: [] });
  });

  it("refuses a company figure the post does not have", () => {
    expect(check("Acme serves 9 million shoppers.").errors).toHaveLength(1);
  });

  it("warns on a company fact that is not in the post", () => {
    expect(check("Your team runs everything on Kubernetes.").warnings).toEqual(["Kubernetes"]);
    expect(check("Acme was founded in Singapore.").warnings).toEqual(["Singapore"]);
  });

  it("warns when the post's technology is claimed as mine", () => {
    expect(check("I know GraphQL well.").warnings).toEqual(["GraphQL"]);
    expect(check("The role uses GraphQL.").warnings).toEqual([]);
  });

  it("lets me say I want the job, and warns when I place myself at the company", () => {
    const wish = "I want to join Acme. I am applying for the Frontend Engineer role at Acme.";
    expect(check(wish)).toEqual({ errors: [], warnings: [] });
    expect(check("At Acme I built a design system.").warnings).toEqual(["how Acme is mentioned"]);
    expect(check("I built a design system for Acme.").warnings).toEqual(["how Acme is mentioned"]);
  });

  it("takes my figures from the cited sources, or the whole bank when none are named", () => {
    const text = "I cut load time by 30%.";
    expect(check(text, ["b-b"]).errors).toEqual([]);
    expect(check(text, ["b-a"]).errors).toHaveLength(1);
    expect(check(text, []).errors).toHaveLength(1);
    expect(check(text).errors).toEqual([]);
  });

  it("refuses a source that is gone", () => {
    expect(check("I like the work.", ["nope"]).errors).toHaveLength(1);
  });
});

describe("what the review found", () => {
  it.each([
    "This role matches 5 years of React experience.",
    "The role needs 5 years of React, which Ana Putri has.",
    "Your team will get 5 years of React from Ana.",
    "Your next hire has 5 years of Kubernetes.",
    "Your stack suits someone with 5 years of React; that is the case here.",
    "The role needs five years of React which is covered.",
    "Your team gets 2 million shoppers worth of care from Ana.",
    "They get an applicant with 2 million shoppers served.",
  ])("refuses a post figure handed to the applicant: %s", (text) => {
    expect(check(text).errors).toHaveLength(1);
  });

  it.each(["Acme has 40 offices.", "Acme grew 30%.", "Acme was founded in 2021."])(
    "never lets the profile back a company figure: %s",
    (text) => {
      expect(check(text).errors[0]).toContain("the job post does not have");
    },
  );

  it("warns when a profile word is attributed to the company", () => {
    expect(check("Your team works with Initech.").warnings).toEqual(["Initech"]);
  });

  it.each([
    ["PT Maju Jaya Tbk", "PT Maju Jaya serves 2 million shoppers."],
    ["Acme Inc.", "Acme Inc. serves 2 million shoppers."],
    ["Acme", "Your product, e.g. the storefront, serves 2 million shoppers."],
    ["Acme", "The Frontend Engineer role asks for 5+ years of React."],
    ["Acme", "They ask for 5+ years of React."],
  ])("accepts an honest company fact (%s): %s", (company, text) => {
    const post = { ...job, company, rawText: `${job.rawText} ${company} is hiring.` };
    expect(verifyWhy(text, bank, post, null)).toEqual({ errors: [], warnings: [] });
  });
});
