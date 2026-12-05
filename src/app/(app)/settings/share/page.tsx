import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { listShareableVersions, listShareLinks } from "@/features/share/service";
import { linkRows } from "@/features/share/ui/owner/link-rows";
import { ShareManager } from "@/features/share/ui/owner/share-manager";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

export default async function ShareSettingsPage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  const db = getDb();
  const [versions, links] = await Promise.all([
    listShareableVersions(db, owner.data.ownerId),
    listShareLinks(db, owner.data.ownerId),
  ]);
  const t = await getTranslations("share");

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-muted-foreground">{t("explain")}</p>
      <ShareManager
        versions={versions.map((v) => ({
          id: v.id,
          label: t("versionName", { title: v.jobTitle ?? t("untitled"), n: v.version }),
        }))}
        links={await linkRows(links)}
      />
    </div>
  );
}
