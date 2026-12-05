import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getOpenLead } from "@/features/intake/leads/service";
import { PasteForm } from "@/features/jobs/ui/paste-form";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

// The form's action fetches a link and runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function NewJobPage({
  searchParams,
}: {
  searchParams: Promise<{ lead?: string }>;
}) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  const { lead: leadId } = await searchParams;
  const lead =
    leadId && isUuid(leadId) ? await getOpenLead(getDb(), owner.data.ownerId, leadId) : null;
  if (leadId && !lead) redirect("/leads");
  const t = await getTranslations("jobs");

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-2.5">
        <Link
          href={lead ? "/leads" : "/jobs"}
          className="text-muted-foreground self-start rounded text-[13px] underline-offset-4 hover:underline"
        >
          {lead ? t("new.leadBack") : t("title")}
        </Link>
        <h1 className="text-4xl leading-tight font-semibold tracking-[-0.04em]">
          {lead ? t("new.leadTitle") : t("new.title")}
        </h1>
        <p className="text-muted-foreground text-base break-words">
          {lead ? t("new.leadFrom", { title: lead.title }) : t("new.lead")}
        </p>
        {lead ? (
          <a
            href={lead.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-6 items-center self-start text-[13px] break-all underline underline-offset-4"
          >
            {t("new.leadOpen", { host: new URL(lead.url).host })}
          </a>
        ) : null}
      </div>
      <PasteForm leadId={lead?.id} />
    </div>
  );
}
