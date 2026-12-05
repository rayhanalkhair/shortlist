import { z } from "zod";
import { fetchJson, mapItems, parseFeed, toLeadInput, type FetchLike } from "./types";

/**
 * https://jobicy.com/jobs-rss-feed (read 2026-12-05): credit Jobicy with a link, keep links on the
 * Jobicy page, drop expired jobs, and start an automated pass at most once an hour (run.ts).
 */
const URL_ = "https://jobicy.com/api/jobs?count=100";
const HOSTS = ["jobicy.com", "www.jobicy.com"];

const Feed = z.object({ jobs: z.array(z.unknown()) });
const Job = z.object({
  id: z.union([z.string(), z.number()]),
  url: z.string(),
  jobTitle: z.string(),
  companyName: z.string().nullish(),
  jobGeo: z.string().nullish(),
  jobDescription: z.string().nullish(),
  jobExcerpt: z.string().nullish(),
  pubDate: z.string().nullish(),
  expiryDate: z.string().nullish(),
});

export async function fetchJobicy(fetcher?: FetchLike) {
  const { jobs } = parseFeed(Feed, await fetchJson(URL_, fetcher));
  return mapItems(jobs, Job, (job) =>
    toLeadInput(
      {
        externalId: job.id,
        url: job.url,
        title: job.jobTitle,
        company: job.companyName,
        location: job.jobGeo?.trim() ? `Remote: ${job.jobGeo.trim()}` : "Remote",
        description: job.jobDescription ?? job.jobExcerpt,
        postedAt: job.pubDate ? new Date(job.pubDate) : null,
        expiresAt: job.expiryDate ? new Date(job.expiryDate) : null,
      },
      HOSTS,
    ),
  );
}
