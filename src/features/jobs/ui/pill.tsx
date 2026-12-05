import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Tone = "good" | "warn" | "bad" | "info" | "teal" | "plain";

const TONES: Record<Tone, string> = {
  good: "bg-success-soft text-success",
  warn: "bg-warning-soft text-warning",
  bad: "bg-danger-soft text-destructive",
  info: "bg-ai-soft text-ai",
  teal: "bg-teal-soft text-teal-soft-foreground",
  plain: "bg-secondary text-secondary-foreground",
};

/** A small labelled state. The words carry the meaning; colour only repeats it. */
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export const QUALITY_TONE = { ok: "good", caution: "warn", avoid: "bad" } as const;
export const STATUS_TONE = {
  saved: "plain",
  applying: "warn",
  applied: "info",
  interview: "teal",
  offer: "good",
  rejected: "bad",
  withdrawn: "plain",
} as const;
