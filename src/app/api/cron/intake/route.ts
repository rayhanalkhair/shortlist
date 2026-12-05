import { findOwnerId, runIntakeFor } from "@/features/intake/run-app";
import { safeEqual } from "@/lib/auth/secrets";
import { env } from "@/lib/env";

// The run stops itself at 50 s. Next reads this literal.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const reply = (body: object, status: number) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * The daily intake (vercel.json). Public, so the secret is the whole protection: Vercel sends it as a
 * bearer token. An unset secret refuses everyone. The run is for `OWNER_EMAIL` only, takes nothing
 * from the request, and answers with counts: no lead, mail or company text leaves here.
 */
export async function GET(request: Request) {
  const expected = env.CRON_SECRET ? `Bearer ${env.CRON_SECRET}` : null;
  if (!safeEqual(request.headers.get("authorization"), expected)) {
    return reply({ error: "unauthorized" }, 401);
  }
  const ownerId = await findOwnerId(env.OWNER_EMAIL);
  if (!ownerId) return reply({ error: "no owner account" }, 503);
  const result = await runIntakeFor(ownerId);
  if (!result.ok) return reply({ error: result.error.code }, 409);
  const { status, added, failed } = result.data;
  return reply({ status, added, failed: failed.length }, 200);
}
