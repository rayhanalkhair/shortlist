import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { JobPage } from "../../service";
import { JOB_PAGE_SIZE, JOB_STATUSES, type JobStatus } from "../../status";
import { modeUnlessInLocation } from "../place";
import { Pill, QUALITY_TONE, STATUS_TONE } from "../pill";
import { ScoreBadge } from "../score-badge";

const href = (status: JobStatus | null, page: number) => {
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return text ? `/jobs?${text}` : "/jobs";
};

export async function JobList({ data, status }: { data: JobPage; status: JobStatus | null }) {
  const t = await getTranslations("jobs");
  const day = new Intl.DateTimeFormat(await getLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
  const all = Object.values(data.counts).reduce((sum, n) => sum + n, 0);

  if (all === 0) {
    return (
      <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
        <h2 className="text-xl font-semibold tracking-tight">{t("empty.title")}</h2>
        <p className="text-muted-foreground">{t("empty.text")}</p>
        <Link href="/jobs/new" className={buttonVariants()}>
          {t("paste")}
        </Link>
      </div>
    );
  }

  const filters = [null, ...JOB_STATUSES];
  const first = (data.page - 1) * JOB_PAGE_SIZE + 1;

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={t("filter")} className="flex flex-wrap gap-1.5">
        {filters.map((value) => (
          <Link
            key={value ?? "all"}
            href={href(value, 1)}
            aria-current={value === status ? "page" : undefined}
            className={cn(
              "bg-secondary text-secondary-foreground flex h-8 items-center rounded-full px-3 text-[13px] font-medium max-sm:h-10",
              value === status && "bg-primary text-primary-foreground",
            )}
          >
            {value ? t(`status.${value}`) : t("all")}{" "}
            <span className="tabular ml-1">{value ? (data.counts[value] ?? 0) : all}</span>
          </Link>
        ))}
      </nav>

      {data.rows.length === 0 ? (
        <p className="text-muted-foreground">{t("noneWithStatus")}</p>
      ) : (
        <ul className="flex flex-col">
          {data.rows.map((job) => (
            <li key={job.id} className="border-t">
              <Link
                href={`/jobs/${job.id}`}
                className="hover:bg-muted flex flex-wrap items-center gap-3 rounded-lg px-2 py-3"
              >
                <ScoreBadge
                  score={job.score}
                  label={job.score === null ? t("notChecked") : t("fitScore")}
                />
                <span className="min-w-40 flex-1">
                  <span className="block text-base font-semibold break-words">{job.title}</span>
                  <span className="text-muted-foreground block text-[13px]">
                    {[
                      job.company,
                      job.location,
                      modeUnlessInLocation(job.location, job.workMode, (mode) => t(`mode.${mode}`)),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Pill tone={QUALITY_TONE[job.quality]}>{t(`quality.${job.quality}`)}</Pill>
                <Pill tone={STATUS_TONE[job.status]}>{t(`status.${job.status}`)}</Pill>
                <span className="text-muted-foreground tabular text-xs">
                  {day.format(job.updatedAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {data.pageCount > 1 ? (
        <nav aria-label={t("pages")} className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground tabular text-xs">
            {t("showing", { first, last: first + data.rows.length - 1, total: data.total })}
          </p>
          <div className="flex gap-2">
            {data.page > 1 ? (
              <Link
                href={href(status, data.page - 1)}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                {t("previous")}
              </Link>
            ) : null}
            {data.page < data.pageCount ? (
              <Link
                href={href(status, data.page + 1)}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                {t("next")}
              </Link>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
