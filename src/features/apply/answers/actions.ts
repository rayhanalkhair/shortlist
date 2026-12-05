"use server";

import { z } from "zod";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { AnswerEdit, AnswerInput } from "./schema";
import { addAnswer, moveAnswer, removeAnswer, updateAnswer } from "./service";

const id = z.uuid("Invalid id.");

export const createAnswer = ownerAction(AnswerInput, (owner, input) =>
  addAnswer(getDb(), owner.ownerId, input),
);

export const editAnswer = ownerAction(z.object({ id, edit: AnswerEdit }), (owner, input) =>
  updateAnswer(getDb(), owner.ownerId, input.id, input.edit),
);

export const reorderAnswer = ownerAction(
  z.object({ id, direction: z.enum(["up", "down"]) }),
  (owner, input) => moveAnswer(getDb(), owner.ownerId, input.id, input.direction),
);

export const deleteAnswer = ownerAction(z.object({ id }), (owner, input) =>
  removeAnswer(getDb(), owner.ownerId, input.id),
);
