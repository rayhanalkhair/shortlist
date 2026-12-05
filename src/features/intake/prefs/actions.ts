"use server";

import { ownerAction } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { PrefsInput } from "./schema";
import { savePrefs } from "./service";

export const saveSearchPrefs = ownerAction(PrefsInput, (owner, values) =>
  savePrefs(getDb(), owner.ownerId, values),
);
