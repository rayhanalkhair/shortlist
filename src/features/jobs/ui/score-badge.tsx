import { cn } from "@/lib/utils";

/** A fit score from 0 to 100, with its meaning for screen readers. A dash means not checked. */
export function ScoreBadge({
  score,
  label,
  large = false,
}: {
  score: number | null;
  label: string;
  large?: boolean;
}) {
  const tone =
    score === null
      ? "bg-secondary text-secondary-foreground"
      : score >= 75
        ? "bg-success-soft text-success"
        : score >= 55
          ? "bg-warning-soft text-warning"
          : "bg-danger-soft text-destructive";
  return (
    <span
      className={cn(
        "tabular grid shrink-0 place-items-center rounded-full font-semibold",
        large ? "size-16 text-2xl" : "size-10 text-sm",
        tone,
      )}
    >
      <span className="sr-only">{label} </span>
      <span aria-hidden={score === null}>{score ?? "–"}</span>
    </span>
  );
}
