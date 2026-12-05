"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { saveJobAndLink } from "@/features/intake/leads/service";
import { safeFetchText } from "@/lib/fetch/safe-fetch";
import { readJobInput } from "./input";
import { setJobStatus, submitApplication } from "./service";
import { JOB_STATUSES } from "./status";

const PasteInput = z.object({
  text: z.string().max(100_000, "That text is too long."),
  url: z.string().max(2000, "That link is too long."),
});

/**
 * Save a job from pasted text, a link, or both. The pages that call this set
 * `export const maxDuration = 60` (it may fetch a page and runs the AI call).
 */
export const addJob = ownerAction(PasteInput, async (owner, form) => {
  const input = await readJobInput(form, safeFetchText);
  if (!input.ok) return input;
  return saveJobAndLink(getDb(), getAiClient(), owner.ownerId, input.data);
});

export const changeJobStatus = ownerAction(
  z.object({ id: z.uuid("Invalid id."), status: z.enum(JOB_STATUSES) }),
  async (owner, { id, status }) => {
    const changed = await setJobStatus(getDb(), owner.ownerId, id, status);
    return changed.ok ? { ok: true as const, data: { status: changed.data.status } } : changed;
  },
);

/** "I submitted it": the person says they sent the application themselves. */
export const submitJob = ownerAction(
  z.object({ id: z.uuid("Invalid id.") }),
  async (owner, { id }) => {
    const changed = await submitApplication(getDb(), owner.ownerId, id);
    return changed.ok ? { ok: true as const, data: { status: changed.data.status } } : changed;
  },
);
