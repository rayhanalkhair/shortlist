"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** Settings tabs are routes. */
const TABS = [
  { key: "prefs", href: "/settings" },
  { key: "answers", href: "/settings/answers" },
  { key: "quota", href: "/settings/quota" },
  { key: "capture", href: "/settings/capture" },
  { key: "watchlist", href: "/settings/watchlist" },
  { key: "share", href: "/settings/share" },
] as const;

export function SettingsTabs() {
  const t = useTranslations("settings");
  const pathname = usePathname();
  return (
    <nav aria-label={t("sections")} className="flex flex-wrap gap-1 border-b">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={pathname === tab.href ? "page" : undefined}
          className={cn(
            "text-muted-foreground -mb-px flex h-10 items-center border-b-2 border-transparent px-3 text-[13px] font-medium max-sm:h-11",
            pathname === tab.href && "border-primary text-foreground",
          )}
        >
          {t(`tabs.${tab.key}`)}
        </Link>
      ))}
    </nav>
  );
}
