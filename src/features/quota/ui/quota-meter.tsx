import { OctagonX, TriangleAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import type { ModelUsage } from "../service";
import { formatResetWib, modelLabel, quotaLevel, quotaPercent } from "../format";

/** "gpt-oss-20b" → "20b" for the phone layout. */
const shortLabel = (label: string) => /(\d+b)$/i.exec(label)?.[1] ?? label;

/**
 * Tokens used today per model (S8). Number, word and icon carry the state; colour only adds to it.
 * `usage` is null when the read failed, which shows a plain message instead of a wrong number.
 */
export async function QuotaMeter({ usage }: { usage: ModelUsage[] | null }) {
  const t = await getTranslations("quota");

  if (usage === null) {
    return (
      <p className="text-muted text-xs" role="status">
        {t("unavailable")}
      </p>
    );
  }

  return (
    <ul aria-label={t("label")} className="flex items-center gap-3">
      {usage.map((u) => {
        const label = modelLabel(u.model);
        const percent = quotaPercent(u.tokensToday, u.limits.tokensPerDay);
        const level = quotaLevel(percent);
        const Icon = level === "full" ? OctagonX : TriangleAlert;
        return (
          <li key={u.model}>
            <div
              role="meter"
              aria-label={label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-valuetext={t("usage", {
                model: label,
                percent,
                reset: formatResetWib(u.resetsAt),
              })}
              className="flex flex-col gap-1"
            >
              <span className="tabular flex items-center gap-1 text-xs whitespace-nowrap">
                <span className="sm:hidden">{shortLabel(label)}</span>
                <span className="hidden sm:inline">{label}</span>
                <span className="font-medium">{percent}%</span>
                {level !== "ok" ? (
                  <>
                    <Icon aria-hidden className="size-3.5" />
                    <span>{t(`level.${level}`)}</span>
                  </>
                ) : null}
              </span>
              <span aria-hidden className="bg-line block h-1 w-full overflow-hidden rounded-full">
                <span
                  className={cn(
                    "block h-full rounded-full",
                    level === "ok" ? "bg-accent" : level === "high" ? "bg-warning" : "bg-danger",
                  )}
                  style={{ width: `${String(percent)}%` }}
                />
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
