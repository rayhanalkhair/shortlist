import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { getQuotaUsage } from "@/features/quota/service";
import { AppHeader } from "@/features/shell/ui/app-header";
import { isLocale } from "@/i18n/messages";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

/**
 * Every page in this group sits behind the owner check (the sweep also requires data pages to call
 * `requireOwner` themselves, because layouts do not re-run on client navigation).
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const usage = await getQuotaUsage(getDb()).catch(() => null);
  const locale = await getLocale();
  const t = await getTranslations("common");

  return (
    <>
      <a
        href="#main"
        className="focus:rounded-control focus:bg-surface sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-20 focus:px-3 focus:py-2"
      >
        {t("skipToContent")}
      </a>
      <AppHeader usage={usage} locale={isLocale(locale) ? locale : "en"} />
      <main id="main" className="max-w-page mx-auto w-full px-4 py-6">
        {children}
      </main>
    </>
  );
}
