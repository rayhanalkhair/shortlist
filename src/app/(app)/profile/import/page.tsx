import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ImportParse } from "@/features/imports/schema";
import { getActiveImport } from "@/features/imports/service";
import { ImportForm } from "@/features/imports/ui/import-form";
import { ImportReview } from "@/features/imports/ui/review";
import { ReviewActions } from "@/features/imports/ui/review-actions";
import { getBank } from "@/features/profile/service";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

// The form's action runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ discarded?: string; gone?: string }>;
}) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const t = await getTranslations("import");
  const db = getDb();
  const waiting = await getActiveImport(db, owner.data.ownerId);
  const parsed = waiting ? ImportParse.safeParse(waiting.parsed) : null;
  const { discarded, gone } = await searchParams;

  const knownSkills =
    parsed?.success === true
      ? new Set((await getBank(db, owner.data.ownerId)).skills.map((s) => s.name.toLowerCase()))
      : new Set<string>();

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-2.5">
        <p className="bg-ai-soft text-ai self-start rounded-full px-2.5 py-0.5 text-xs font-medium">
          {waiting ? t("step2") : t("step1")}
        </p>
        <h1 className="text-4xl leading-tight font-semibold tracking-[-0.04em]">
          {waiting ? t("reviewTitle") : t("title")}
        </h1>
        <p className="text-muted-foreground text-base">{waiting ? t("reviewLead") : t("lead")}</p>
      </div>

      {!waiting && discarded === "1" ? (
        <p
          role="status"
          className="bg-success-soft text-success rounded-lg px-3 py-2.5 text-[13px]"
        >
          {t("discarded")}
        </p>
      ) : null}

      {!waiting && gone === "1" ? (
        <p
          role="status"
          className="bg-warning-soft text-warning rounded-lg px-3 py-2.5 text-[13px]"
        >
          {t("gone")}
        </p>
      ) : null}

      {!waiting ? (
        <ImportForm />
      ) : parsed?.success === true ? (
        <ImportReview importId={waiting.id} parsed={parsed.data} knownSkills={knownSkills} />
      ) : (
        <div className="flex max-w-xs flex-col gap-3">
          <p role="alert" className="text-destructive">
            {t("broken")}
          </p>
          <ReviewActions importId={waiting.id} canApply={false} />
        </div>
      )}
    </div>
  );
}
