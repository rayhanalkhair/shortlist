import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PasteForm } from "@/features/jobs/ui/paste-form";
import { requireOwner } from "@/lib/auth/guard";

// The form's action fetches a link and runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function NewJobPage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  const t = await getTranslations("jobs");

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-2.5">
        <Link
          href="/jobs"
          className="text-muted-foreground self-start rounded text-[13px] underline-offset-4 hover:underline"
        >
          {t("title")}
        </Link>
        <h1 className="text-4xl leading-tight font-semibold tracking-[-0.04em]">
          {t("new.title")}
        </h1>
        <p className="text-muted-foreground text-base">{t("new.lead")}</p>
      </div>
      <PasteForm />
    </div>
  );
}
