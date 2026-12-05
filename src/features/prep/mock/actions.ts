"use server";

import { z } from "zod";
import { getAiClient } from "@/lib/ai";
import { ownerAction } from "@/lib/auth/guard";
import { StoryInput } from "@/features/prep/stories/schema";
import { getDb } from "@/lib/db";
import { submitAnswer } from "./answer";
import { saveAnswerStory } from "./save";
import { AnswerInput } from "./schema";
import { abandonSession, startSession } from "./service";
import { finishSession } from "./summary";

const id = z.uuid("Invalid id.");

export const startMock = ownerAction(z.object({ jobId: id }), (owner, { jobId }) =>
  startSession(getDb(), owner.ownerId, jobId),
);

export const abandonMock = ownerAction(z.object({ sessionId: id }), (owner, { sessionId }) =>
  abandonSession(getDb(), owner.ownerId, sessionId),
);

/** The page that calls these two sets `export const maxDuration = 60` (they run the AI call). */
export const answerQuestion = ownerAction(AnswerInput, (owner, input) =>
  submitAnswer(getDb(), getAiClient(), owner.ownerId, input),
);

export const finishMock = ownerAction(z.object({ sessionId: id }), (owner, { sessionId }) =>
  finishSession(getDb(), getAiClient(), owner.ownerId, sessionId),
);

export const saveAnswerAsStory = ownerAction(
  z.object({ turnId: id, story: StoryInput }),
  (owner, { turnId, story }) => saveAnswerStory(getDb(), owner.ownerId, turnId, story),
);
