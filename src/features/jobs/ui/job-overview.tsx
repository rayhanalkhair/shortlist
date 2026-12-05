import { getTranslations } from "next-intl/server";
import type { JobRequirement } from "@/lib/db/schema/jobs";
import { cn } from "@/lib/utils";
import { JOB_AI_MAX_CHARS } from "../prompt";
import type { JobRow } from "../service";
import { StatusControl } from "./status-control";

const money = new Intl.NumberFormat("en-US");

export async function JobOverview({ job, appliedOn }: { job: JobRow; appliedOn: string | null }) {
  const t = await getTranslations("jobs");

  const amounts = [job.salaryMin, job.salaryMax]
    .filter((n) => n !== null)
    .map((n) => money.format(n));
  const pay =
    amounts.length > 0
      ? [
          job.salaryCurrency,
          [...new Set(amounts)].join(" – "),
          job.salaryPeriod ? t(`per.${job.salaryPeriod}`) : null,
        ]
          .filter(Boolean)
          .join(" ")
      : t("payUnknown");

  const section = (title: string, items: string[]) =>
    items.length === 0 ? null : (
      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          {items.map((text, i) => (
            <li key={i}>{text}</li>
          ))}
        </ul>
      </section>
    );
  const texts = (list: JobRequirement[]) => list.map((r) => r.text);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="flex min-w-0 flex-col gap-7 break-words">
        <section className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold tracking-tight">{t("flags.title")}</h2>
          {job.rawText.length > JOB_AI_MAX_CHARS ? (
            <p className="bg-warning-soft text-warning rounded-lg px-3 py-2.5 text-[13px]">
              {t("partlyRead")}
            </p>
          ) : null}
          {job.redFlags.length === 0 ? (
            <p className="text-muted-foreground">{t("flags.none")}</p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {job.redFlags.map((flag, i) => (
                  <li
                    key={i}
                    className={cn(
                      "flex flex-col gap-0.5 rounded-lg px-3 py-2.5 text-[13px]",
                      flag.severity === "high"
                        ? "bg-danger-soft text-destructive"
                        : flag.severity === "medium"
                          ? "bg-warning-soft text-warning"
                          : "bg-secondary text-secondary-foreground",
                    )}
                  >
                    <b>
                      {t(`flags.code.${flag.code}`)} ({t(`flags.severity.${flag.severity}`)})
                    </b>
                    <q>{flag.evidence}</q>
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground text-xs">{t("flags.note")}</p>
            </>
          )}
        </section>
        {section(t("mustHaves"), texts(job.mustHaves))}
        {section(t("niceToHaves"), texts(job.niceToHaves))}
        {section(t("responsibilities"), job.responsibilities)}
      </div>
      <aside className="flex flex-col gap-4">
        <StatusControl jobId={job.id} status={job.status} appliedOn={appliedOn} />
        <dl className="flex flex-col gap-1 text-[13px]">
          <dt className="font-medium">{t("pay")}</dt>
          <dd className="text-muted-foreground tabular mb-2">{pay}</dd>
          <dt className="font-medium">{t("source")}</dt>
          <dd className="text-muted-foreground break-all">
            {job.sourceUrl ? (
              <a
                href={job.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary rounded underline underline-offset-4"
              >
                {job.sourceUrl}
              </a>
            ) : (
              t("pasted")
            )}
          </dd>
        </dl>
      </aside>
    </div>
  );
}
