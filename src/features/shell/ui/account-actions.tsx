"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { setLocale } from "@/i18n/actions";
import { LOCALES, type Locale } from "@/i18n/messages";
import { authClient } from "@/lib/auth/client";

const NAMES: Record<Locale, string> = { en: "English", id: "Bahasa Indonesia" };

/** Language choice and sign out. Rendered once in the bar (wide) and once in the phone menu. */
export function AccountActions({ locale }: { locale: Locale }) {
  const t = useTranslations("nav");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <span className="text-muted">{t("language")}</span>
        <select
          value={locale}
          disabled={pending}
          onChange={(event) => {
            const next = event.target.value;
            startTransition(async () => {
              await setLocale({ locale: next });
              router.refresh();
            });
          }}
          className="rounded-control border-line-strong bg-surface min-h-11 border px-2 text-sm sm:min-h-10"
        >
          {LOCALES.map((l) => (
            <option key={l} value={l}>
              {NAMES[l]}
            </option>
          ))}
        </select>
      </label>
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            await authClient.signOut();
            router.replace("/sign-in");
            router.refresh();
          });
        }}
      >
        <LogOut aria-hidden className="size-4" />
        {t("signOut")}
      </Button>
    </>
  );
}
