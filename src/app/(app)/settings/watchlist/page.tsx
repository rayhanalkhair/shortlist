import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SOURCE_NAMES } from "@/features/intake/leads/source";
import { lastRun, STALE_RUN_MS } from "@/features/intake/run";
import { listCompanies } from "@/features/intake/watchlist/service";
import { RunNow, Watchlist } from "@/features/intake/watchlist/ui/watchlist";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

// "Run now" fetches the sources and runs AI calls. Next reads this literal.
export const maxDuration = 60;

const FEEDS = ["himalayas", "remoteok", "jobicy"] as const;

/** Times are shown in Jakarta time, like the quota reset. */
const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

function runState(run: Awaited<ReturnType<typeof lastRun>>) {
  if (!run) return null;
  const failed = (run.cursor as { failed?: string[] }).failed ?? [];
  const stale = Date.now() - run.startedAt.getTime() > STALE_RUN_MS;
  const key = run.status === "running" ? (stale ? "died" : "going") : run.status;
  return {
    key,
    at: `${when.format(run.startedAt)} WIB`,
    added: run.stats.added ?? 0,
    stopped: Boolean(run.stats.stopped),
    failed,
  };
}

export default async function WatchlistPage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  const db = getDb();
  const companies = await listCompanies(db, owner.data.ownerId);
  const run = runState(await lastRun(db, owner.data.ownerId));
  const t = await getTranslations("settings.watchlist");

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <section aria-labelledby="fetch-heading" className="flex flex-col gap-3">
        <h2 id="fetch-heading" className="text-xl font-semibold tracking-tight">
          {t("fetchTitle")}
        </h2>
        <p className="text-muted-foreground">{t("fetchLead")}</p>
        <p className="text-[13px]">
          {t("feeds")}{" "}
          {FEEDS.map((feed, i) => (
            <span key={feed}>
              {i > 0 ? ", " : ""}
              <a
                href={SOURCE_NAMES[feed].home}
                target="_blank"
                rel="noopener"
                className="inline-flex min-h-6 items-center underline underline-offset-4"
              >
                {SOURCE_NAMES[feed].name}
              </a>
            </span>
          ))}
          .
        </p>
        <div className="text-[13px]">
          {run ? (
            <>
              <p>{t(`last.${run.key}`, { at: run.at, added: run.added })}</p>
              {run.stopped ? <p>{t("stopped")}</p> : null}
              {run.failed.length > 0 ? (
                <p>{t("failed", { names: run.failed.join(", ") })}</p>
              ) : null}
            </>
          ) : (
            <p>{t("never")}</p>
          )}
        </div>
        <RunNow />
      </section>
      <section aria-labelledby="watch-heading" className="flex flex-col gap-3">
        <h2 id="watch-heading" className="text-xl font-semibold tracking-tight">
          {t("title")}
        </h2>
        <p className="text-muted-foreground">{t("lead")}</p>
        <Watchlist companies={companies} />
      </section>
    </div>
  );
}
