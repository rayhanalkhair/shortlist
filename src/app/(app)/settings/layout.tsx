import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { SettingsTabs } from "@/features/intake/prefs/ui/settings-tabs";
import { requireOwner } from "@/lib/auth/guard";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  const t = await getTranslations("settings");

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em]">{t("heading")}</h1>
      <SettingsTabs />
      {children}
    </div>
  );
}
