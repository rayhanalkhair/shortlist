import "server-only";
import { sql } from "drizzle-orm";
import { getAiClient } from "@/lib/ai";
import { getDb } from "@/lib/db";
import { user } from "@/lib/db/schema/index";
import { env } from "@/lib/env";
import { fakeFeeds } from "./adapters/fixtures";
import { getMailSource } from "./email/config";
import { runIntake } from "./run";

/** The run wired to this app's database, AI client, mailbox and feeds. */
export function runIntakeFor(ownerId: string) {
  return runIntake(getDb(), ownerId, {
    ai: getAiClient(),
    mail: getMailSource(),
    ...(env.FEEDS_PROVIDER === "fake" && { fetcher: fakeFeeds }),
  });
}

export async function findOwnerId(email: string): Promise<string | null> {
  const [owner] = await getDb()
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = ${email.trim().toLowerCase()}`);
  return owner?.id ?? null;
}
