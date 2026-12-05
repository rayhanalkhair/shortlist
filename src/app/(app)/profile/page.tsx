import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { getBank } from "@/features/profile/service";
import { ItemSection } from "@/features/profile/ui/item-section";
import { ProfileHeader } from "@/features/profile/ui/profile-header";
import { SkillsSection } from "@/features/profile/ui/skills-section";
import { toItemView, toProfileView } from "@/features/profile/ui/view";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

const KINDS = ["experience", "education", "project", "certification"] as const;

export default async function ProfilePage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const t = await getTranslations("profile");
  const bank = await getBank(getDb(), owner.data.ownerId);
  const items = bank.items.map(toItemView);
  const isEmpty = bank.profile === null && items.length === 0 && bank.skills.length === 0;

  return (
    <div className="flex flex-col gap-10">
      <ProfileHeader profile={toProfileView(bank.profile)} />

      {isEmpty ? (
        <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
          <p className="text-base">{t("empty.text")}</p>
          <a href="#section-experience" className={buttonVariants()}>
            {t("empty.action")}
          </a>
        </div>
      ) : null}

      {KINDS.map((kind) => (
        <ItemSection key={kind} kind={kind} items={items.filter((i) => i.kind === kind)} />
      ))}

      <SkillsSection
        skills={bank.skills.map((s) => ({ id: s.id, name: s.name, category: s.category }))}
      />
    </div>
  );
}
