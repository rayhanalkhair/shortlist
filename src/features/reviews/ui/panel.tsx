import { getLocale, getTranslations } from "next-intl/server";
import { Pill } from "@/features/jobs/ui/pill";
import { ScoreBadge } from "@/features/jobs/ui/score-badge";
import type { ReviewRow } from "../service";
import { RunCriticButton } from "./run-button";

const TONE = { high: "bad", medium: "warn", low: "plain" } as const;

/** The AI critic beside a frozen resume (S9): its latest score and points, most serious first. */
export async function CriticPanel({
  versionId,
  review,
}: {
  versionId: string;
  review: ReviewRow | null;
}) {
  const t = await getTranslations("critic");
  const date = new Intl.DateTimeFormat(await getLocale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });

  return (
    <section
      aria-labelledby="critic-title"
      className="bg-muted flex flex-col gap-3 rounded-xl p-3.5"
    >
      <h2 id="critic-title" className="text-[13px] font-semibold">
        {t("title")}
      </h2>

      {review ? (
        <>
          <div className="flex items-center gap-3">
            <ScoreBadge score={review.score} label={t("score")} />
            {/* The AI writes in English, whatever the interface language is. */}
            <p lang="en" className="min-w-0 text-[13px] break-words">
              {review.summary}
            </p>
          </div>
          {review.items.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {review.items.map((item, i) => (
                <li key={i} className="bg-background flex flex-col gap-1 rounded-lg border p-2.5">
                  <p className="flex flex-wrap items-center gap-2">
                    <Pill tone={TONE[item.severity]}>{t(`severity.${item.severity}`)}</Pill>
                    <span lang="en" className="text-muted-foreground text-xs break-words">
                      {item.target ?? item.section}
                    </span>
                  </p>
                  <p lang="en" className="text-[13px] font-medium break-words">
                    {item.issue}
                  </p>
                  <p lang="en" className="text-muted-foreground text-[13px] break-words">
                    {item.suggestion}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px]">{t("noItems")}</p>
          )}
          <p className="text-muted-foreground text-xs">
            {t("made", { date: date.format(review.createdAt) })}
          </p>
        </>
      ) : (
        <p className="text-muted-foreground text-[13px]">{t("empty")}</p>
      )}

      <RunCriticButton versionId={versionId} again={review !== null} />
      <p className="text-muted-foreground text-xs">{t("note")}</p>
    </section>
  );
}
