export type QuotaLevel = "ok" | "high" | "full";

/** Whole percent of the daily limit used, 0..100. Any non-zero use shows as at least 1. */
export function quotaPercent(used: number, limit: number): number {
  if (limit <= 0) return 100;
  if (used <= 0) return 0;
  return Math.min(100, Math.max(1, Math.round((used / limit) * 100)));
}

/** A word for the meter, so state never depends on colour alone. */
export function quotaLevel(percent: number): QuotaLevel {
  if (percent >= 100) return "full";
  if (percent >= 80) return "high";
  return "ok";
}

/** "openai/gpt-oss-20b" → "gpt-oss-20b". */
export function modelLabel(model: string): string {
  const slash = model.lastIndexOf("/");
  return slash === -1 ? model : model.slice(slash + 1);
}

/** The daily counter resets at 00:00 UTC; people here read it as WIB (UTC+7). */
export function formatResetWib(iso: string): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
  return `${time} WIB`;
}
