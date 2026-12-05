"use server";

import { z } from "zod";
import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { ShareLinkInput } from "./schema";
import { createShareLink, revokeShareLink } from "./service";

export const createLink = ownerAction(ShareLinkInput, (owner, input) =>
  createShareLink(getDb(), owner.ownerId, input),
);

export const revokeLink = ownerAction(z.object({ id: z.uuid("Invalid id.") }), (owner, input) =>
  revokeShareLink(getDb(), owner.ownerId, input.id),
);
