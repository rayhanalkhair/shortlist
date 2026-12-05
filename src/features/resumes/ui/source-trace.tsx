"use client";

import { Info } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";

/** Where a bullet came from: a button, so it works by keyboard and touch (spec §7). */
export function SourceTrace({
  n,
  title,
  itemId,
  sources,
}: {
  n: number;
  title: string;
  itemId: string;
  /** The bank bullets as they read now; empty when they are gone. */
  sources: string[];
}) {
  const t = useTranslations("resumes.source");
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button size="icon-sm" variant="ghost" aria-label={t("label", { n, title })}>
            <Info aria-hidden className="text-primary" />
          </Button>
        }
      />
      <PopoverContent align="end">
        <PopoverTitle>{t("title")}</PopoverTitle>
        {sources.length === 0 ? (
          <p className="text-muted-foreground">{t("gone")}</p>
        ) : (
          sources.map((text, i) => (
            <p key={i} className="text-muted-foreground break-words">
              {text}
            </p>
          ))
        )}
        <Link
          href={`/profile#item-${itemId}`}
          className="text-primary self-start rounded underline underline-offset-4"
        >
          {t("open")}
        </Link>
      </PopoverContent>
    </Popover>
  );
}
