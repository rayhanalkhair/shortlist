"use client";

import { createAuthClient } from "better-auth/react";

/** Browser-side Better Auth client; used only to sign in and out (sign-up is disabled server-side). */
export const authClient = createAuthClient();
