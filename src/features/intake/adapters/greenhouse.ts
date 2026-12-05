import { z } from "zod";
import { htmlToText } from "@/lib/fetch/html-text";
import { fetchJson, mapItems, parseFeed, toLeadInput, type FetchLike } from "./types";

/** https://developers.greenhouse.io/job-board.html: public, no key. */
const Feed = z.object({ jobs: z.array(z.unknown()) });
const Job = z.object({
  id: z.number(),
  title: z.string(),
  absolute_url: z.string(),
  location: z.object({ name: z.string().nullish() }).nullish(),
  content: z.string().nullish(),
  updated_at: z.string().nullish(),
});

export async function fetchGreenhouse(token: string, company: string, fetcher?: FetchLike) {
  const url = `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`;
  const { jobs } = parseFeed(Feed, await fetchJson(url, fetcher));
  return mapItems(jobs, Job, (job) =>
    // A company may serve its postings from its own careers host, so any https host is kept.
    toLeadInput(
      {
        externalId: `${token}:${String(job.id)}`,
        url: job.absolute_url,
        title: job.title,
        company,
        location: job.location?.name,
        // `content` is markup written as entities: the first pass turns it back into markup.
        description: htmlToText(job.content ?? ""),
        postedAt: job.updated_at ? new Date(job.updated_at) : null,
      },
      null,
    ),
  );
}
