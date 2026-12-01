import type { ProfileItemRow, ProfileRow } from "../service";

/** Plain, serialisable shapes handed from the server page to the client editors. */
export interface ItemView {
  id: string;
  kind: ProfileItemRow["kind"];
  title: string;
  org: string | null;
  location: string | null;
  /** "YYYY-MM" */
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
  bullets: { id: string; text: string }[];
  tags: string[];
}

export interface ProfileView {
  fullName: string;
  headline: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  summary: string | null;
  links: { label: string; url: string }[];
}

const month = (date: string | null) => (date === null ? null : date.slice(0, 7));

export function toItemView(row: ProfileItemRow): ItemView {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    org: row.org,
    location: row.location,
    startDate: month(row.startDate),
    endDate: month(row.endDate),
    isCurrent: row.isCurrent,
    bullets: row.bullets.map((b) => ({ id: b.id, text: b.text })),
    tags: row.tags,
  };
}

export function toProfileView(row: ProfileRow | null): ProfileView {
  return {
    fullName: row?.fullName ?? "",
    headline: row?.headline ?? null,
    email: row?.email ?? null,
    phone: row?.phone ?? null,
    location: row?.location ?? null,
    summary: row?.summary ?? null,
    links: row?.links ?? [],
  };
}
