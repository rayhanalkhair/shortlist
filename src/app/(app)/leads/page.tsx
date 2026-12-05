import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { listLeads, listMail } from "@/features/intake/leads/service";
import { isLeadStatus } from "@/features/intake/leads/status";
import { LeadsFeedback, RankButton } from "@/features/intake/ui/lead-actions";
import { LeadList, MailList } from "@/features/intake/ui/lead-list";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

// "Rank new leads" and "Read now" run AI calls (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const query = await searchParams;
  const status = isLeadStatus(query.status) ? query.status : "new";
  const db = getDb();
  const data = await listLeads(db, owner.data.ownerId, {
    status,
    page: Number(query.page ?? 1),
  });
  const mail = await listMail(db, owner.data.ownerId);
  const t = await getTranslations("leads");

  return (
    <LeadsFeedback>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1
              id="leads-heading"
              tabIndex={-1}
              className="text-4xl leading-tight font-semibold tracking-[-0.04em]"
            >
              {t("title")}
            </h1>
            <p className="text-muted-foreground">{t("lead")}</p>
          </div>
          <RankButton count={data.unranked} />
        </div>
        <LeadList data={data} status={status} />
        <MailList {...mail} />
      </div>
    </LeadsFeedback>
  );
}
