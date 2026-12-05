import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { listJobs } from "@/features/jobs/service";
import { isJobStatus } from "@/features/jobs/status";
import { JobList } from "@/features/jobs/ui/list/job-list";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const query = await searchParams;
  const status = isJobStatus(query.status) ? query.status : null;
  const data = await listJobs(getDb(), owner.data.ownerId, {
    status,
    page: Number(query.page ?? 1),
  });
  const t = await getTranslations("jobs");
  const all = Object.values(data.counts).reduce((sum, n) => sum + n, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl leading-tight font-semibold tracking-[-0.04em]">{t("title")}</h1>
          <p className="text-muted-foreground">{t("count", { count: all })}</p>
        </div>
        {all > 0 ? (
          <Link href="/jobs/new" className={buttonVariants()}>
            {t("paste")}
          </Link>
        ) : null}
      </div>
      <JobList data={data} status={status} />
    </div>
  );
}
