import "server-only";
import { headers } from "next/headers";
import { env } from "@/lib/env";
import { getAuth } from "./index";
import { createOwnerGuard } from "./owner";

/**
 * The app's owner guard. Every Server Action is `ownerAction(...)` and every non-public route is
 * `withOwner(...)`, both imported from here; test/auth/sweep.test.ts fails the build otherwise.
 */
export const { requireOwner, ownerAction, withOwner } = createOwnerGuard({
  getSession: async () => getAuth().api.getSession({ headers: await headers() }),
  getOwnerEmail: () => env.OWNER_EMAIL,
});
