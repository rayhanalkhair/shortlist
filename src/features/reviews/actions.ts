"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { reviewResume } from "./service";

/** The page that calls this sets `export const maxDuration = 60` (it runs the AI call). */
export const critiqueResume = ownerAction(
  z.object({ versionId: z.uuid("Invalid id.") }),
  (owner, input) => reviewResume(getDb(), getAiClient(), owner.ownerId, input.versionId),
);
