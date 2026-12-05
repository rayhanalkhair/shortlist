"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { WhyEdit } from "./schema";
import { saveWhyAnswer, writeWhyAnswers } from "./service";

const id = z.uuid("Invalid id.");

/** The page that calls this sets `export const maxDuration = 60` (it runs the AI call). */
export const writeWhy = ownerAction(
  z.object({ jobId: id, replaceEdited: z.boolean() }),
  (owner, input) => writeWhyAnswers(getDb(), getAiClient(), owner.ownerId, input),
);

export const editWhy = ownerAction(
  z.object({ id, text: WhyEdit, previous: z.string().max(5000) }),
  (owner, input) => saveWhyAnswer(getDb(), owner.ownerId, input),
);
