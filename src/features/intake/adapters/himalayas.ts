import { z } from "zod";
import { fetchJson, mapItems, parseFeed, toLeadInput, type FetchLike } from "./types";

/**
 * https://himalayas.app/api (terms read 2026-12-05): no key; every apply link must be the API's
 * `applicationLink`, unchanged, with Himalayas named and linked; expired jobs go. The newest page
 * (20 at most) is read once a run.
 */
const URL_ = "https://himalayas.app/jobs/api?limit=20";
const HOSTS = ["himalayas.app"];

const Feed = z.object({ jobs: z.array(z.unknown()) });
const Job = z.object({
  guid: z.string(),
  applicationLink: z.string(),
  title: z.string(),
  companyName: z.string().nullish(),
  locationRestrictions: z.array(z.string()).nullish(),
  description: z.string().nullish(),
  excerpt: z.string().nullish(),
  pubDate: z.number().nullish(),
  expiryDate: z.number().nullish(),
});

const date = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000) : null;

export async function fetchHimalayas(fetcher?: FetchLike) {
  const { jobs } = parseFeed(Feed, await fetchJson(URL_, fetcher));
  return mapItems(jobs, Job, (job) =>
    toLeadInput(
      {
        externalId: job.guid,
        url: job.applicationLink,
        title: job.title,
        company: job.companyName,
        // Every job on this feed is remote; the list says from where.
        location: job.locationRestrictions?.length
          ? `Remote: ${job.locationRestrictions.join(", ")}`
          : "Remote",
        description: job.description ?? job.excerpt,
        postedAt: date(job.pubDate),
        expiresAt: date(job.expiryDate),
      },
      HOSTS,
    ),
  );
}
