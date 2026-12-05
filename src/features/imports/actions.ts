"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { ok } from "@/lib/result";
import { applyImport, discardImport } from "./apply";
import { readImportInput } from "./input";
import { parseResume } from "./service";

/**
 * Import a resume from a PDF upload or pasted text. The owner check runs first, then the input is
 * read (size, magic bytes, page and time limits, all in memory), then the AI parse. Only the id of
 * the resulting import goes back to the browser; the review screen reads the rest on the server.
 * The page that renders the form sets `export const maxDuration = 60` (this runs the AI call).
 */
export const parseImport = ownerAction(z.instanceof(FormData), async (owner, form) => {
  const input = await readImportInput(form);
  if (!input.ok) return input;
  const parsed = await parseResume(getDb(), getAiClient(), owner.ownerId, input.data);
  return parsed.ok ? ok({ importId: parsed.data.importId }) : parsed;
});

const ImportId = z.object({ id: z.uuid("Invalid id.") });

export const applyReviewedImport = ownerAction(ImportId, (owner, { id }) =>
  applyImport(getDb(), owner.ownerId, id),
);

export const discardReviewedImport = ownerAction(ImportId, (owner, { id }) =>
  discardImport(getDb(), owner.ownerId, id),
);
