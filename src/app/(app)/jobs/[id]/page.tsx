import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getLatestFit } from "@/features/fit/service";
import { getJob } from "@/features/jobs/service";
import { JobHeader } from "@/features/jobs/ui/job-header";
import { JobOverview } from "@/features/jobs/ui/job-overview";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ existing?: string }>;
}) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const job = isUuid(id) ? await getJob(db, owner.data.ownerId, id) : null;
  if (!job) notFound();

  const latest = await getLatestFit(db, owner.data.ownerId, job.id);
  const t = await getTranslations("jobs");
  const { existing } = await searchParams;
  const appliedOn = job.appliedAt
    ? new Intl.DateTimeFormat(await getLocale(), {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      }).format(job.appliedAt)
    : null;

  return (
    <div className="flex flex-col gap-6">
      <JobHeader job={job} score={latest?.fit.score ?? null} tab="overview" />
      {existing === "1" ? (
        <p role="status" className="bg-ai-soft text-ai rounded-lg px-3 py-2.5 text-[13px]">
          {t("existing")}
        </p>
      ) : null}
      <JobOverview job={job} appliedOn={appliedOn} />
    </div>
  );
}
