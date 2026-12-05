"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** The job's tabs are routes under /jobs/[id]. Apply is the last step. */
const TABS = ["overview", "fit", "resumes", "prep", "apply"] as const;

export function JobTabs({ jobId }: { jobId: string }) {
  const t = useTranslations("jobs");
  const current = useSelectedLayoutSegment() ?? "overview";
  // The mock interview is part of Prep.
  const segment = current === "mock" ? "prep" : current;
  return (
    <nav aria-label={t("sections")} className="flex flex-wrap gap-1 border-b">
      {TABS.map((tab) => (
        <Link
          key={tab}
          href={tab === "overview" ? `/jobs/${jobId}` : `/jobs/${jobId}/${tab}`}
          aria-current={segment === tab ? "page" : undefined}
          className={cn(
            "text-muted-foreground -mb-px flex h-10 items-center border-b-2 border-transparent px-3 text-[13px] font-medium",
            segment === tab && "border-primary text-foreground",
          )}
        >
          {t(`tabs.${tab}`)}
        </Link>
      ))}
    </nav>
  );
}
