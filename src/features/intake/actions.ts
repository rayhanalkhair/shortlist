"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { fail } from "@/lib/result";
import { jobTextOf, parsePayload } from "./capture/payload";
import { promoteLead, retryMail, saveJobAndLink, setLeadStatus } from "./leads/service";
import { runIntakeFor } from "./run-app";
import { triageLeads } from "./triage/service";

const Id = z.uuid("Invalid id.");

/**
 * The pages that call `rankLeads`, `readMail` and `saveLeadAsJob` run an AI call and set
 * `export const maxDuration = 60`.
 */
export const rankLeads = ownerAction(z.object({}), (owner) =>
  triageLeads(getDb(), getAiClient(), owner.ownerId),
);

/** "Run now": the same run as the daily cron. `/settings/watchlist` sets `maxDuration = 60`. */
export const runNow = ownerAction(z.object({}), (owner) => runIntakeFor(owner.ownerId));

export const readMail = ownerAction(z.object({ id: Id }), (owner, { id }) =>
  retryMail(getDb(), getAiClient(), owner.ownerId, id),
);

export const changeLeadStatus = ownerAction(
  z.object({ id: Id, status: z.enum(["new", "dismissed"]) }),
  (owner, { id, status }) => setLeadStatus(getDb(), owner.ownerId, id, status),
);

export const saveLeadAsJob = ownerAction(
  z.object({ leadId: Id, text: z.string().max(100_000, "That text is too long.") }),
  (owner, { leadId, text }) => promoteLead(getDb(), getAiClient(), owner.ownerId, leadId, text),
);

/**
 * Save a captured page: the shape is checked again here, then the usual parse and lead link. The
 * address is stored and shown, never requested (D9). `/capture` sets `maxDuration = 60`.
 */
export const saveCapture = ownerAction(
  // `link` is true when the browser confirmed the address or the person did.
  z.object({ page: z.unknown(), link: z.boolean() }),
  async (owner, input) => {
    const page = parsePayload(input.page);
    if (!page) return fail("validation", "That page could not be read. Send it again.");
    return saveJobAndLink(
      getDb(),
      getAiClient(),
      owner.ownerId,
      { text: jobTextOf(page), sourceUrl: new URL(page.url).href },
      { link: input.link },
    );
  },
);
