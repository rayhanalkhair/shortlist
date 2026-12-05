"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { LetterEdit } from "./schema";
import { freezeLetter, generateLetter, saveLetter } from "./service";

const id = z.uuid("Invalid id.");
const revision = z.string().length(64, "Reload the page.");

/** The page that calls this sets `export const maxDuration = 60` (it runs the AI call). */
export const writeCoverLetter = ownerAction(z.object({ jobId: id, key: id }), (owner, input) =>
  generateLetter(getDb(), getAiClient(), owner.ownerId, input),
);

export const saveCoverLetter = ownerAction(
  z.object({ id, edit: LetterEdit, revision }),
  (owner, input) => saveLetter(getDb(), owner.ownerId, input.id, input.edit, input.revision),
);

export const freezeCoverLetter = ownerAction(
  z.object({ id, acknowledged: z.array(z.string().max(200)).max(500), revision }),
  (owner, input) =>
    freezeLetter(getDb(), owner.ownerId, input.id, input.acknowledged, input.revision),
);
