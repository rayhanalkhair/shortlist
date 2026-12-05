"use server";

import { z } from "zod";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { addCompany, removeCompany, setCompanyActive } from "./service";

const Id = z.uuid("Invalid id.");

export const addWatchCompany = ownerAction(
  z.object({
    url: z.string().max(2000, "That link is too long."),
    name: z.string().max(200, "That name is too long."),
  }),
  (owner, input) => addCompany(getDb(), owner.ownerId, input),
);

export const setWatchActive = ownerAction(
  z.object({ id: Id, active: z.boolean() }),
  (owner, { id, active }) => setCompanyActive(getDb(), owner.ownerId, id, active),
);

export const removeWatchCompany = ownerAction(z.object({ id: Id }), (owner, { id }) =>
  removeCompany(getDb(), owner.ownerId, id),
);
