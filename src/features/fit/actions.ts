"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { assessFit } from "./service";

/** The page that calls this sets `export const maxDuration = 60` (it runs the AI call). */
export const checkFit = ownerAction(
  z.object({ jobId: z.uuid("Invalid id.") }),
  (owner, { jobId }) => assessFit(getDb(), getAiClient(), owner.ownerId, jobId),
);
