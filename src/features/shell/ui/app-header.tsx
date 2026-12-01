import Link from "next/link";
import { APP } from "@/config/app";
import { QuotaMeter } from "@/features/quota/ui/quota-meter";
import type { ModelUsage } from "@/features/quota/service";
import type { Locale } from "@/i18n/messages";
import { AccountActions } from "./account-actions";
import { Nav } from "./nav";

/** Top bar: name, navigation, per-model AI usage. The phone layout collapses the nav into a menu. */
export function AppHeader({ usage, locale }: { usage: ModelUsage[] | null; locale: Locale }) {
  return (
    <header className="border-line bg-surface relative border-b">
      <div className="max-w-page mx-auto flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2">
        <Link href="/" className="rounded-control px-1 text-base font-semibold">
          {APP.name}
        </Link>
        <div className="order-3 w-full sm:order-2 sm:w-auto">
          <QuotaMeter usage={usage} />
        </div>
        <div className="order-2 sm:order-3">
          <Nav actions={<AccountActions locale={locale} />} />
        </div>
      </div>
    </header>
  );
}
