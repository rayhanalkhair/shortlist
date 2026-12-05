import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { ScoreBadge } from "@/features/jobs/ui/score-badge";
import { cn } from "@/lib/utils";
import type { LeadItem, LeadPage, MailLists } from "../leads/service";
import { LEAD_STATUSES, type LeadStatus } from "../leads/status";
import { SOURCE_NAMES } from "../leads/source";
import { LeadStatusButton, ReadMailButton, SaveLeadButton } from "./lead-actions";

const href = (status: LeadStatus, page = 1) => {
  const query = new URLSearchParams();
  if (status !== "new") query.set("status", status);
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return text ? `/leads?${text}` : "/leads";
};

/** A feed can name a hundred countries; the row shows the start. */
const brief = (text: string) => (text.length > 120 ? `${text.slice(0, 120).trimEnd()}…` : text);

async function Lead({ lead }: { lead: LeadItem }) {
  const t = await getTranslations("leads");
  const why = lead.excluded
    ? "keyword" in lead.excluded
      ? t("skippedKeyword", { keyword: lead.excluded.keyword })
      : t("skippedLocation", { location: brief(lead.excluded.location) })
    : (lead.reason ?? (lead.score === null ? t("notRanked") : null));
  const small = cn(buttonVariants({ variant: "outline", size: "sm" }), "max-sm:h-11");
  const source = SOURCE_NAMES[lead.source];

  return (
    <li className="flex flex-wrap items-start gap-3 border-t py-3">
      <ScoreBadge score={lead.score} label={lead.score === null ? t("notRanked") : t("score")} />
      <div className="min-w-48 flex-1">
        <h2 className="text-base font-semibold break-words">{lead.title}</h2>
        <p className="text-muted-foreground text-[13px] break-words">
          {[lead.company, lead.location && brief(lead.location)].filter(Boolean).join(" · ")}
        </p>
        {why ? <p className="text-[13px] break-words">{why}</p> : null}
        <p className="text-muted-foreground text-xs">
          {t("source")}{" "}
          {source.home ? (
            // A followed link: the feeds ask for one.
            <a
              href={source.home}
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-6 items-center underline underline-offset-4"
            >
              {source.name}
            </a>
          ) : (
            source.name
          )}
        </p>
        <a
          href={lead.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-muted-foreground inline-flex min-h-6 items-center text-xs break-all underline underline-offset-4"
        >
          {t("open", { host: lead.host })}
          <span className="sr-only"> {t("newTab", { title: lead.title })}</span>
        </a>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {lead.status === "promoted" ? (
          lead.jobId ? (
            <Link href={`/jobs/${lead.jobId}`} className={small}>
              {t("openJob")}
            </Link>
          ) : null
        ) : (
          <>
            {lead.hasText ? (
              <SaveLeadButton id={lead.id} title={lead.title} />
            ) : (
              <Link
                href={`/jobs/new?lead=${lead.id}`}
                className={small}
                aria-label={t("promoteNamed", { title: lead.title })}
              >
                {t("promote")}
              </Link>
            )}
            <LeadStatusButton
              id={lead.id}
              title={lead.title}
              to={lead.status === "dismissed" ? "new" : "dismissed"}
            />
          </>
        )}
      </div>
    </li>
  );
}

export async function LeadList({ data, status }: { data: LeadPage; status: LeadStatus }) {
  const t = await getTranslations("leads");
  const total = data.counts.new + data.counts.dismissed + data.counts.promoted;

  if (total === 0) {
    return (
      <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
        <h2 className="text-xl font-semibold tracking-tight">{t("empty.title")}</h2>
        <p className="text-muted-foreground">{t("empty.text")}</p>
        <Link href="/settings/capture" className={buttonVariants()}>
          {t("empty.action")}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={t("filter")} className="flex flex-wrap gap-1.5">
        {LEAD_STATUSES.map((value) => (
          <Link
            key={value}
            href={href(value)}
            aria-current={value === status ? "page" : undefined}
            className={cn(
              "bg-secondary text-secondary-foreground flex h-8 items-center rounded-full px-3 text-[13px] font-medium max-sm:h-10",
              value === status && "bg-primary text-primary-foreground",
            )}
          >
            {t(`status.${value}`)} <span className="tabular ml-1">{data.counts[value]}</span>
          </Link>
        ))}
      </nav>

      {data.rows.length === 0 ? (
        <p className="text-muted-foreground">{t(`none.${status}`)}</p>
      ) : (
        <ul className="flex flex-col">
          {data.rows.map((lead) => (
            <Lead key={lead.id} lead={lead} />
          ))}
        </ul>
      )}

      {data.pageCount > 1 ? (
        <nav aria-label={t("pages")} className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground tabular text-xs">
            {t("page", { page: data.page, count: data.pageCount })}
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

export async function MailList({ waiting, ignored, waitingTotal, ignoredTotal }: MailLists) {
  const t = await getTranslations("leads.mail");
  if (waiting.length === 0 && ignored.length === 0) return null;
  return (
    <section aria-labelledby="mail-heading" className="flex flex-col gap-3">
      <h2 id="mail-heading" className="text-xl font-semibold tracking-tight">
        {t("title")}
      </h2>
      {waiting.length > 0 ? (
        <ul className="flex flex-col">
          {waiting.map((item) => (
            <li key={item.id} className="flex flex-wrap items-start gap-3 border-t py-3">
              <div className="min-w-48 flex-1">
                <p className="font-medium break-words">{item.subject}</p>
                <p className="text-muted-foreground text-[13px] break-all">{item.from}</p>
                <p className="text-[13px]">
                  {t(item.status === "failed" ? "failed" : item.partly ? "partly" : "waiting")}
                </p>
              </div>
              <ReadMailButton id={item.id} subject={item.subject} />
            </li>
          ))}
        </ul>
      ) : null}
      {waitingTotal > waiting.length ? (
        <p className="text-muted-foreground text-xs">
          {t("more", { shown: waiting.length, total: waitingTotal })}
        </p>
      ) : null}
      {ignored.length > 0 ? (
        <details>
          <summary className="min-h-8 cursor-pointer text-[13px] font-medium">
            {t("ignored", { count: ignoredTotal })}
          </summary>
          <p className="text-muted-foreground text-xs">{t("ignoredNote")}</p>
          {ignoredTotal > ignored.length ? (
            <p className="text-muted-foreground text-xs">
              {t("more", { shown: ignored.length, total: ignoredTotal })}
            </p>
          ) : null}
          <ul className="mt-2 flex flex-col gap-1.5">
            {ignored.map((item) => (
              <li key={item.id} className="text-[13px] break-words">
                {item.subject || t("unreadable")}
                <span className="text-muted-foreground break-all"> {item.from}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
