import { getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import { formatResetWib, modelLabel, quotaLevel, quotaPercent } from "../format";
import type { ModelUsage } from "../service";
import { AI_MODELS } from "@/config/ai";

/** Per model: today's use, the background share of it (D11), and when the day resets. */
export async function QuotaCards({ usage }: { usage: ModelUsage[] }) {
  const t = await getTranslations("settings.quota");
  const tq = await getTranslations("quota");
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-muted-foreground">{t("lead")}</p>
      <ul className="flex flex-col gap-4">
        {usage.map((u) => {
          const percent = quotaPercent(u.tokensToday, u.limits.tokensPerDay);
          const level = quotaLevel(percent);
          const name = modelLabel(u.model);
          const reset = formatResetWib(u.resetsAt);
          // Background work runs on the small model only.
          const background = u.model === AI_MODELS.small;
          return (
            <li key={u.model} className="bg-muted flex flex-col gap-2.5 rounded-xl p-5">
              <div className="flex flex-wrap justify-between gap-2">
                <h2 className="font-semibold">{name}</h2>
                <p
                  className={cn(
                    "tabular font-semibold",
                    level === "high" && "text-warning",
                    level === "full" && "text-destructive",
                  )}
                >
                  {t("today", { percent })}
                  {level === "ok" ? "" : ` ${tq(`level.${level}`)}`}
                </p>
              </div>
              <div
                role="meter"
                aria-label={name}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="bg-border h-1 overflow-hidden rounded-full"
              >
                <span
                  aria-hidden
                  className={cn(
                    "block h-full rounded-full",
                    level === "ok" ? "bg-ai" : level === "high" ? "bg-warning" : "bg-destructive",
                  )}
                  style={{ width: `${String(percent)}%` }}
                />
              </div>
              <p className="text-muted-foreground tabular text-xs">
                {background
                  ? t("background", {
                      percent: quotaPercent(u.backgroundTokensToday, u.limits.tokensPerDay),
                      cap: quotaPercent(u.limits.backgroundTokensPerDay, u.limits.tokensPerDay),
                    })
                  : t("interactiveOnly")}{" "}
                {tq("resets", { reset })}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
