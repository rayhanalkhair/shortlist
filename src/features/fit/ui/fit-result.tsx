import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Pill } from "@/features/jobs/ui/pill";
import { ScoreBadge } from "@/features/jobs/ui/score-badge";
import type { ProfileItemRow } from "@/features/profile/service";
import { modelLabel } from "@/features/quota/format";
import { AI_FEATURES } from "@/config/ai";
import type { FitRow } from "../service";

const STATUS_TONE = { met: "good", partial: "warn", missing: "bad" } as const;

export async function FitResultView({
  fit,
  items,
  unchecked,
}: {
  fit: FitRow;
  items: ProfileItemRow[];
  /** Requirements of the job that were too many to send. */
  unchecked: number;
}) {
  const t = await getTranslations("fit");
  const tj = await getTranslations("jobs");
  const byId = new Map(items.map((i) => [i.id, i]));

  const backing = (ref: string) => {
    if (ref.startsWith("skill:")) {
      return (
        <Link
          key={ref}
          href="/profile#section-skills"
          className="text-primary rounded underline underline-offset-4"
        >
          {t("skill", { name: ref.slice(6) })}
        </Link>
      );
    }
    const [itemId = "", bulletId] = ref.split("/");
    const item = byId.get(itemId);
    if (!item) return <span key={ref}>{t("removed")}</span>;
    const name = [item.title, item.org].filter(Boolean).join(", ");
    const position = item.bullets.findIndex((b) => b.id === bulletId);
    return (
      <Link
        key={ref}
        href={`/profile#item-${item.id}`}
        className="text-primary rounded underline underline-offset-4"
      >
        {position === -1 ? name : t("bulletOf", { name, n: position + 1 })}
      </Link>
    );
  };

  return (
    <div className="flex flex-col gap-7 break-words">
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex flex-col items-center gap-1.5">
          <ScoreBadge score={fit.score} label={tj("fitScore")} large />
          <Pill tone="teal">{t(`verdict.${fit.verdict}`)}</Pill>
        </div>
        <div className="min-w-52 flex-1">
          <h2 className="text-[13px] font-semibold">{t("summary")}</h2>
          <p className="text-muted-foreground">{fit.summary}</p>
        </div>
      </div>

      <section className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold tracking-tight">{t("requirements")}</h2>
        {unchecked > 0 ? (
          <p className="bg-warning-soft text-warning rounded-lg px-3 py-2.5 text-[13px]">
            {t("unchecked", { count: unchecked })}
          </p>
        ) : null}
        <ul className="flex flex-col">
          {fit.requirements.map((r, i) => (
            <li key={i} className="flex flex-wrap items-start gap-3 border-t py-3">
              <Pill tone={STATUS_TONE[r.status]}>{t(`status.${r.status}`)}</Pill>
              <div className="min-w-40 flex-1">
                <p className="font-medium">{r.text}</p>
                {r.evidence.length > 0 ? (
                  <p className="text-muted-foreground flex flex-wrap gap-x-2 text-xs">
                    <span>{t("backedBy")}</span>
                    {r.evidence.map(backing)}
                  </p>
                ) : null}
                {r.note ? <p className="text-muted-foreground text-xs">{r.note}</p> : null}
              </div>
              <Pill tone={r.kind === "must" ? "plain" : "info"}>{t(`kind.${r.kind}`)}</Pill>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-muted-foreground text-xs">
        {t("guide", { model: modelLabel(AI_FEATURES.fit.model) })}
      </p>
    </div>
  );
}
