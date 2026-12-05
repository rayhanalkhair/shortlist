"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { generateQuestions } from "./service";

const id = z.uuid("Invalid id.");

/** The page that calls this sets `export const maxDuration = 60` (it runs the AI call). */
export const writeQuestions = ownerAction(z.object({ jobId: id, key: id }), (owner, input) =>
  generateQuestions(getDb(), getAiClient(), owner.ownerId, input),
);
