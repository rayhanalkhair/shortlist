import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getBank } from "@/features/profile/service";
import { HeaderForm } from "@/features/profile/ui/header-form";
import { ItemSection } from "@/features/profile/ui/item-section";
import { SkillsSection } from "@/features/profile/ui/skills-section";
import { toItemView, toProfileView } from "@/features/profile/ui/view";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

const KINDS = ["experience", "project", "education", "certification"] as const;

export default async function ProfilePage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const t = await getTranslations("profile");
  const bank = await getBank(getDb(), owner.data.ownerId);
  const items = bank.items.map(toItemView);
  const isEmpty = bank.profile === null && items.length === 0 && bank.skills.length === 0;

  return (
    <div className="max-w-reading mx-auto flex flex-col gap-8">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>

      {isEmpty ? (
        <div className="rounded-card border-line bg-surface flex flex-col items-start gap-3 border p-6">
          <p>{t("empty.text")}</p>
          <a
            href="#section-experience"
            className="rounded-control bg-accent text-accent-fg hover:bg-accent-hover inline-flex min-h-11 items-center px-4 text-sm font-medium sm:min-h-10"
          >
            {t("empty.action")}
          </a>
        </div>
      ) : null}

      <section aria-labelledby="details-title" className="flex flex-col gap-3">
        <h2 id="details-title" className="text-xl font-semibold">
          {t("details.title")}
        </h2>
        <HeaderForm profile={toProfileView(bank.profile)} />
      </section>

      {KINDS.map((kind) => (
        <ItemSection key={kind} kind={kind} items={items.filter((i) => i.kind === kind)} />
      ))}

      <SkillsSection
        skills={bank.skills.map((s) => ({ id: s.id, name: s.name, category: s.category }))}
      />
    </div>
  );
}
