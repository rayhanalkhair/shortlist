import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import type { JobRow } from "../service";
import { Pill, QUALITY_TONE } from "./pill";
import { ScoreBadge } from "./score-badge";

/** The top of a job: where you came from, what it is, and its tabs. */
export async function JobHeader({
  job,
  score,
  tab,
}: {
  job: JobRow;
  score: number | null;
  tab: "overview" | "fit" | "resumes";
}) {
  const t = await getTranslations("jobs");
  const line = [
    job.company,
    job.location,
    job.workMode === "unknown" ? null : t(`mode.${job.workMode}`),
    job.employmentType,
    job.seniority,
  ]
    .filter(Boolean)
    .join(" · ");
  const tabs = [
    { key: "overview", href: `/jobs/${job.id}` },
    { key: "fit", href: `/jobs/${job.id}/fit` },
    { key: "resumes", href: `/jobs/${job.id}/resumes` },
  ] as const;

  return (
    <div className="flex flex-col gap-3">
      <Link
        href="/jobs"
        className="text-muted-foreground self-start rounded text-[13px] underline-offset-4 hover:underline"
      >
        {t("title")}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em] break-words">
            {job.title}
          </h1>
          {line ? <p className="text-muted-foreground">{line}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          {score === null ? null : <ScoreBadge score={score} label={t("fitScore")} />}
          <Pill tone={QUALITY_TONE[job.quality]}>
            {t("qualityLabel", { value: t(`quality.${job.quality}`) })}
          </Pill>
        </div>
      </div>
      <nav aria-label={t("sections")} className="flex gap-1 border-b">
        {tabs.map(({ key, href }) => (
          <Link
            key={key}
            href={href}
            aria-current={tab === key ? "page" : undefined}
            className={cn(
              "text-muted-foreground -mb-px flex h-10 items-center border-b-2 border-transparent px-3 text-[13px] font-medium",
              tab === key && "border-primary text-foreground",
            )}
          >
            {t(`tabs.${key}`)}
          </Link>
        ))}
      </nav>
    </div>
  );
}
