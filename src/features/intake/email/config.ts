import "server-only";
import { env } from "@/lib/env";
import { createGmailSource, type MailSource } from "./gmail";

export const DEFAULT_GMAIL_LABEL = "job-alerts";

/** Null until all three Gmail secrets are set. The intake run calls this (phase 10). */
export function getMailSource(): MailSource | null {
  const { GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_LABEL } = env;
  if (!GMAIL_CLIENT_ID || !GMAIL_CLIENT_SECRET || !GMAIL_REFRESH_TOKEN) return null;
  return createGmailSource({
    clientId: GMAIL_CLIENT_ID,
    clientSecret: GMAIL_CLIENT_SECRET,
    refreshToken: GMAIL_REFRESH_TOKEN,
    label: GMAIL_LABEL ?? DEFAULT_GMAIL_LABEL,
  });
}
