import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FIT_MAX_REQUIREMENTS } from "@/features/fit/prompt";
import { getLatestFit } from "@/features/fit/service";
import { CheckFitButton } from "@/features/fit/ui/check-button";
import { FitResultView } from "@/features/fit/ui/fit-result";
import { getJob } from "@/features/jobs/service";
import { JobHeader } from "@/features/jobs/ui/job-header";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

// The check button's action runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function JobFitPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const job = isUuid(id) ? await getJob(db, owner.data.ownerId, id) : null;
  if (!job) notFound();

  const latest = await getLatestFit(db, owner.data.ownerId, job.id);
  const t = await getTranslations("fit");

  return (
    <div className="flex flex-col gap-6">
      <JobHeader job={job} score={latest?.fit.score ?? null} tab="fit" />
      {latest ? (
        <>
          {latest.stale ? (
            <p role="status" className="bg-ai-soft text-ai rounded-lg px-3 py-2.5 text-[13px]">
              <b>{t("stale.title")}</b> {t("stale.text")}
            </p>
          ) : null}
          <CheckFitButton jobId={job.id} again />
          <FitResultView
            fit={latest.fit}
            items={latest.bank.items}
            unchecked={Math.max(
              0,
              job.mustHaves.length + job.niceToHaves.length - FIT_MAX_REQUIREMENTS,
            )}
          />
        </>
      ) : (
        <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
          <h2 className="text-xl font-semibold tracking-tight">{t("empty.title")}</h2>
          <p className="text-muted-foreground">{t("empty.text")}</p>
          <CheckFitButton jobId={job.id} again={false} />
          <Link
            href="/profile"
            className="text-primary rounded text-[13px] underline underline-offset-4"
          >
            {t("empty.profile")}
          </Link>
        </div>
      )}
    </div>
  );
}
