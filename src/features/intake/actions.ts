"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { promoteLead, retryMail, setLeadStatus } from "./leads/service";
import { triageLeads } from "./triage/service";

const Id = z.uuid("Invalid id.");

/**
 * The pages that call `rankLeads`, `readMail` and `saveLeadAsJob` run an AI call and set
 * `export const maxDuration = 60`.
 */
export const rankLeads = ownerAction(z.object({}), (owner) =>
  triageLeads(getDb(), getAiClient(), owner.ownerId),
);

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
