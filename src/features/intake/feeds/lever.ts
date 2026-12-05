import { z } from "zod";
import { asText, fetchJson, mapItems, parseFeed, toLeadInput, type FetchLike } from "./types";

/** https://github.com/lever/postings-api: public, no key; the EU instance has its own host. */
const Feed = z.array(z.unknown());
const Job = z.object({
  id: z.string(),
  text: z.string(),
  hostedUrl: z.string(),
  categories: z.object({ location: z.string().nullish() }).nullish(),
  workplaceType: z.string().nullish(),
  createdAt: z.number().nullish(),
  descriptionPlain: z.string().nullish(),
  lists: z.array(z.object({ text: z.string(), content: z.string() })).nullish(),
  additionalPlain: z.string().nullish(),
});

const HOSTS = ["jobs.lever.co", "jobs.eu.lever.co"];

export async function fetchLever(token: string, company: string, eu: boolean, fetcher?: FetchLike) {
  const host = eu ? "api.eu.lever.co" : "api.lever.co";
  const jobs = parseFeed(
    Feed,
    await fetchJson(`https://${host}/v0/postings/${token}?mode=json`, fetcher),
  );
  return mapItems(jobs, Job, (job) => {
    const place = job.categories?.location?.trim();
    return toLeadInput(
      {
        externalId: `${token}:${job.id}`,
        url: job.hostedUrl,
        title: job.text,
        company,
        location: job.workplaceType === "remote" ? (place ? `Remote: ${place}` : "Remote") : place,
        description: [
          asText(job.descriptionPlain),
          ...(job.lists ?? []).map((list) => `<p>${list.text}</p><ul>${list.content}</ul>`),
          asText(job.additionalPlain),
        ]
          .filter(Boolean)
          .join("\n"),
        postedAt: job.createdAt ? new Date(job.createdAt) : null,
      },
      HOSTS,
    );
  });
}
