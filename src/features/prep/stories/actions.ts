"use server";

import { z } from "zod";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { StoryInput } from "./schema";
import { approveStory, createStory, deleteStory, saveStory } from "./service";

const id = z.uuid("Invalid id.");
const revision = z.string().length(64, "Reload the page.");

export const addStory = ownerAction(z.object({ story: StoryInput }), (owner, { story }) =>
  createStory(getDb(), owner.ownerId, story),
);

export const editStory = ownerAction(
  z.object({ id, story: StoryInput, revision }),
  (owner, input) => saveStory(getDb(), owner.ownerId, input.id, input.story, input.revision),
);

export const confirmStory = ownerAction(
  z.object({ id, acknowledged: z.array(z.string().max(200)).max(500), revision }),
  (owner, input) =>
    approveStory(getDb(), owner.ownerId, input.id, input.acknowledged, input.revision),
);

export const removeStory = ownerAction(z.object({ id }), (owner, input) =>
  deleteStory(getDb(), owner.ownerId, input.id),
);
