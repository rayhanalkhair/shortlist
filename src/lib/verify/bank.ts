import { vocabularyOf } from "./text";

/** The profile bank as the checks see it. */
export interface VerifyBank {
  profile: {
    fullName: string;
    headline: string | null;
    summary: string | null;
    location: string | null;
    email: string | null;
    phone: string | null;
    links: { label: string; url: string }[];
  } | null;
  items: {
    id: string;
    kind: "experience" | "project" | "education" | "certification";
    isCurrent: boolean;
    title: string;
    org: string | null;
    location: string | null;
    startDate: string | null;
    endDate: string | null;
    tags: string[];
    bullets: { id: string; text: string }[];
  }[];
  skills: { name: string }[];
}

export function bankVocabulary(bank: VerifyBank): Set<string> {
  const p = bank.profile;
  const texts = [
    p?.fullName,
    p?.headline,
    p?.summary,
    p?.location,
    ...(p?.links ?? []).flatMap((l) => [l.label, l.url]),
    ...bank.items.flatMap((i) => [
      i.title,
      i.org,
      i.location,
      ...i.tags,
      ...i.bullets.map((b) => b.text),
    ]),
    ...bank.skills.map((s) => s.name),
  ];
  return vocabularyOf(texts.filter((v): v is string => Boolean(v)));
}

export const linkList = (links: { label: string; url: string }[]) =>
  JSON.stringify(links.map((l) => [l.label, l.url]));
