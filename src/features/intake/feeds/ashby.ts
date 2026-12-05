import { z } from "zod";
import { asText, fetchJson, mapItems, parseFeed, toLeadInput, type FetchLike } from "./types";

/** https://developers.ashbyhq.com/docs/public-job-posting-api: public; honour `isListed`. */
const Feed = z.object({ jobs: z.array(z.unknown()) });
const Job = z.object({
  id: z.string(),
  title: z.string(),
  jobUrl: z.string(),
  isListed: z.boolean(),
  isRemote: z.boolean().nullish(),
  location: z.string().nullish(),
  descriptionPlain: z.string().nullish(),
  descriptionHtml: z.string().nullish(),
  publishedAt: z.string().nullish(),
});

const HOSTS = ["jobs.ashbyhq.com"];

export async function fetchAshby(token: string, company: string, fetcher?: FetchLike) {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${token}`;
  const { jobs } = parseFeed(Feed, await fetchJson(url, fetcher));
  return mapItems(jobs, Job, (job) => {
    if (!job.isListed) return null;
    const place = job.location?.trim();
    return toLeadInput(
      {
        externalId: `${token}:${job.id}`,
        url: job.jobUrl,
        title: job.title,
        company,
        location: job.isRemote ? (place ? `Remote: ${place}` : "Remote") : place,
        description: job.descriptionHtml ?? asText(job.descriptionPlain),
        postedAt: job.publishedAt ? new Date(job.publishedAt) : null,
      },
      HOSTS,
    );
  });
}
