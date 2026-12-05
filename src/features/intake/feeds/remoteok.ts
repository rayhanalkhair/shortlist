import { z } from "zod";
import { fetchJson, mapItems, parseFeed, toLeadInput, type FetchLike } from "./types";

/**
 * The terms travel in the first element of the answer (read 2026-12-05): name Remote OK as the
 * source and link to the posting's page there with a followed link; no logo.
 */
const URL_ = "https://remoteok.com/api";
const HOSTS = ["remoteok.com", "www.remoteok.com"];

const Feed = z.array(z.unknown());
const Job = z.object({
  id: z.union([z.string(), z.number()]),
  position: z.string(),
  url: z.string(),
  company: z.string().nullish(),
  location: z.string().nullish(),
  description: z.string().nullish(),
  date: z.string().nullish(),
});

export async function fetchRemoteOk(fetcher?: FetchLike) {
  // The legal notice has no `position`, so it falls out with any other item that is not a job.
  const items = parseFeed(Feed, await fetchJson(URL_, fetcher));
  return mapItems(items, Job, (job) =>
    toLeadInput(
      {
        externalId: job.id,
        url: job.url,
        title: job.position,
        company: job.company,
        location: job.location?.trim() ? `Remote: ${job.location.trim()}` : "Remote",
        description: job.description,
        postedAt: job.date ? new Date(job.date) : null,
      },
      HOSTS,
    ),
  );
}
