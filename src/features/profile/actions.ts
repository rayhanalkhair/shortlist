"use server";

import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import {
  AddSkillsSchema,
  IdSchema,
  ItemInputSchema,
  MoveItemSchema,
  ProfileInputSchema,
  UpdateItemSchema,
} from "./schema";
import {
  addSkills,
  createItem,
  deleteItem,
  moveItem,
  removeSkill,
  updateItem,
  upsertProfile,
} from "./service";

export const saveProfile = ownerAction(ProfileInputSchema, (owner, input) =>
  upsertProfile(getDb(), owner.ownerId, input),
);

export const addItem = ownerAction(ItemInputSchema, (owner, input) =>
  createItem(getDb(), owner.ownerId, input),
);

export const editItem = ownerAction(UpdateItemSchema, (owner, { id, item }) =>
  updateItem(getDb(), owner.ownerId, id, item),
);

export const removeItem = ownerAction(IdSchema, (owner, { id }) =>
  deleteItem(getDb(), owner.ownerId, id),
);

export const reorderItem = ownerAction(MoveItemSchema, (owner, { id, direction }) =>
  moveItem(getDb(), owner.ownerId, id, direction),
);

export const addProfileSkills = ownerAction(AddSkillsSchema, (owner, { skills }) =>
  addSkills(getDb(), owner.ownerId, skills),
);

export const deleteSkill = ownerAction(IdSchema, (owner, { id }) =>
  removeSkill(getDb(), owner.ownerId, id),
);
