import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { APP } from "@/config/app";
import { formatResetWib, modelLabel, quotaLevel, quotaPercent } from "@/features/quota/format";
import { getQuotaUsage } from "@/features/quota/service";
import { AppSidebar, type UsageView } from "@/features/shell/ui/app-sidebar";
import { isLocale } from "@/i18n/messages";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

/**
 * The owner check for the shell. Layouts do not re-run on client navigation, so every page in this
 * group calls `requireOwner` itself too (the sweep enforces it).
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const usage: UsageView[] | null = await getQuotaUsage(getDb())
    .then((rows) =>
      rows.map((u) => {
        const percent = quotaPercent(u.tokensToday, u.limits.tokensPerDay);
        return {
          label: modelLabel(u.model),
          percent,
          level: quotaLevel(percent),
          reset: formatResetWib(u.resetsAt),
        };
      }),
    )
    .catch(() => null);
  const locale = await getLocale();
  const t = await getTranslations("common");

  return (
    <TooltipProvider>
      <SidebarProvider>
        <a
          href="#main"
          className="focus:bg-background sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:px-3 focus:py-2"
        >
          {t("skipToContent")}
        </a>
        <AppSidebar usage={usage} locale={isLocale(locale) ? locale : "en"} />
        <SidebarInset>
          <header className="flex h-14 items-center gap-2 border-b px-3 md:hidden">
            <SidebarTrigger />
            <span className="text-base font-semibold tracking-tight">{APP.name}</span>
          </header>
          <div
            id="main"
            tabIndex={-1}
            className="mx-auto w-full max-w-3xl px-5 py-8 md:px-10 md:py-12"
          >
            {children}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
