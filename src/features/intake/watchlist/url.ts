import { isBoardToken, type Ats } from "./token";

export interface BoardRef {
  ats: Ats;
  boardToken: string;
  eu: boolean;
}

const HOSTS: Record<string, { ats: Ats; eu: boolean }> = {
  "boards.greenhouse.io": { ats: "greenhouse", eu: false },
  "job-boards.greenhouse.io": { ats: "greenhouse", eu: false },
  "jobs.lever.co": { ats: "lever", eu: false },
  "jobs.eu.lever.co": { ats: "lever", eu: true },
  "jobs.ashbyhq.com": { ats: "ashby", eu: false },
};

/** Reads the board out of a pasted careers address, in code. The address is never requested. */
export function parseCareersUrl(raw: string): BoardRef | null {
  const text = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(withScheme)) return null;
  const url = new URL(withScheme);
  // Own keys only: a host called `constructor` must not find one on the prototype.
  const known = Object.hasOwn(HOSTS, url.hostname) ? HOSTS[url.hostname] : undefined;
  if (url.protocol !== "https:" || url.username || url.password || !known) return null;

  const [first = "", second] = url.pathname.split("/").filter(Boolean);
  // Greenhouse's embedded board names the company in the query.
  const name =
    known.ats === "greenhouse" && first === "embed"
      ? second === "job_board"
        ? (url.searchParams.get("for") ?? "")
        : ""
      : first;
  const boardToken = name.toLowerCase();
  return isBoardToken(boardToken) ? { ...known, boardToken } : null;
}
