"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { ResumeEdit } from "./schema";
import { cloneVersion, freezeVersion, saveDraft, tailorResume } from "./service";

const id = z.uuid("Invalid id.");

/** The page that calls this sets `export const maxDuration = 60` (it runs the AI call). */
export const tailor = ownerAction(z.object({ jobId: id, key: id }), (owner, input) =>
  tailorResume(getDb(), getAiClient(), owner.ownerId, input),
);

export const saveResume = ownerAction(z.object({ id, edit: ResumeEdit }), (owner, input) =>
  saveDraft(getDb(), owner.ownerId, input.id, input.edit),
);

export const freezeResume = ownerAction(
  z.object({ id, acknowledged: z.array(z.string().max(200)).max(500) }),
  (owner, input) => freezeVersion(getDb(), owner.ownerId, input.id, input.acknowledged),
);

export const cloneResume = ownerAction(z.object({ id }), (owner, input) =>
  cloneVersion(getDb(), owner.ownerId, input.id),
);
