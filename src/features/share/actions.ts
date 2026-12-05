"use server";

import { z } from "zod";
import { getDb } from "@/lib/db";
import { guestAction } from "@/features/share/guest-action";
import { GuestReview } from "./schema";
import { submitReview } from "./service";

/**
 * Public on purpose, and the only action in this file: a reviewer has no account. The token is the
 * authority, and `submitReview` holds the rate limit and the caps. Owner actions for share links are
 * in owner-actions.ts.
 */
export const submitGuestReview = guestAction(
  GuestReview.extend({ token: z.string().max(100) }),
  ({ token, ...review }) => submitReview(getDb(), token, review),
);
