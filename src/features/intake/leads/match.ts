import { normaliseUrl } from "../email/links";

/**
 * Whether two addresses are the same posting. LinkedIn writes one job several ways, so there the
 * job number decides (unverified against real alerts). Anywhere else only tracking parameters, the
 * fragment and a trailing slash are ignored: no rule is invented for a site we have no sample of.
 */
export function matchKey(raw: string): string | null {
  if (!URL.canParse(raw)) return null;
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.toLowerCase();
  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) {
    const path = /^\/(?:comm\/)?jobs\/view\/(?:[^/]*-)?(\d+)\/?$/.exec(url.pathname)?.[1];
    const current = url.pathname.startsWith("/jobs/") ? url.searchParams.get("currentJobId") : null;
    const id = path ?? (current && /^\d+$/.test(current) ? current : null);
    if (id) return `linkedin:${id}`;
  }
  url.pathname = url.pathname.replace(/(?<=.)\/+$/, "");
  return normaliseUrl(url);
}
