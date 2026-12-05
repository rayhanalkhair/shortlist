"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { ResumeEdit } from "./schema";
import { cloneVersion, freezeVersion, saveDraft, tailorResume } from "./service";

const id = z.uuid("Invalid id.");
const revision = z.string().length(64, "Reload the page.");

/** The page that calls this sets `export const maxDuration = 60` (it runs the AI call). */
export const tailor = ownerAction(z.object({ jobId: id, key: id }), (owner, input) =>
  tailorResume(getDb(), getAiClient(), owner.ownerId, input),
);

export const saveResume = ownerAction(
  z.object({ id, edit: ResumeEdit, revision }),
  (owner, input) => saveDraft(getDb(), owner.ownerId, input.id, input.edit, input.revision),
);

export const freezeResume = ownerAction(
  z.object({ id, acknowledged: z.array(z.string().max(200)).max(500), revision }),
  (owner, input) =>
    freezeVersion(getDb(), owner.ownerId, input.id, input.acknowledged, input.revision),
);

export const cloneResume = ownerAction(z.object({ id }), (owner, input) =>
  cloneVersion(getDb(), owner.ownerId, input.id),
);
