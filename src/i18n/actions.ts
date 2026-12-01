"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { ownerAction } from "@/lib/auth/guard";
import { ok } from "@/lib/result";
import { LOCALES, LOCALE_COOKIE } from "./messages";

export const setLocale = ownerAction(
  z.object({ locale: z.enum(LOCALES) }),
  async (_owner, input) => {
    (await cookies()).set(LOCALE_COOKIE, input.locale, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
    return ok({ locale: input.locale });
  },
);
