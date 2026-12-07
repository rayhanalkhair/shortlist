import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import type { JobRow } from "../service";
import { Pill, QUALITY_TONE } from "./pill";
import { modeUnlessInLocation } from "./place";
import { ScoreBadge } from "./score-badge";

/** The top of a job: where you came from and what it is. The tabs are passed in. */
export async function JobHeader({
  job,
  score,
  children,
}: {
  job: JobRow;
  score: number | null;
  children: ReactNode;
}) {
  const t = await getTranslations("jobs");
  const line = [
    job.company,
    job.location,
    modeUnlessInLocation(job.location, job.workMode, (mode) => t(`mode.${mode}`)),
    job.employmentType,
    job.seniority,
  ]
    .filter(Boolean)
    .join(" · ");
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
      {children}
    </div>
  );
}
