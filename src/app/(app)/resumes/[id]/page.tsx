import { Download, Lock } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { getJob } from "@/features/jobs/service";
import { Pill } from "@/features/jobs/ui/pill";
import { getBank } from "@/features/profile/service";
import { getVersion, revisionOf } from "@/features/resumes/service";
import { listHumanReviews, listShareLinks } from "@/features/share/service";
import { HumanReviews } from "@/features/share/ui/owner/human-reviews";
import { linkRows } from "@/features/share/ui/owner/link-rows";
import { ShareManager } from "@/features/share/ui/owner/share-manager";
import { CloneButton } from "@/features/resumes/ui/clone-button";
import { ResumeDraft } from "@/features/resumes/ui/resume-draft";
import { ResumePreview } from "@/features/resumes/ui/preview";
import { verifyResume } from "@/lib/verify/resume";
import { getLatestReview } from "@/features/reviews/service";
import { CriticPanel } from "@/features/reviews/ui/panel";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

// The critic button's action runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function ResumePage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const version = isUuid(id) ? await getVersion(db, owner.data.ownerId, id) : null;
  if (!version) notFound();
  const { row, doc } = version;

  const job = row.jobId ? await getJob(db, owner.data.ownerId, row.jobId) : null;
  const bank = await getBank(db, owner.data.ownerId);
  const t = await getTranslations("resumes");
  const review =
    row.status === "frozen" ? await getLatestReview(db, owner.data.ownerId, row.id) : null;
  const frozen = row.status === "frozen";
  const people = frozen ? await listHumanReviews(db, owner.data.ownerId, row.id) : [];
  const links = frozen
    ? await linkRows(await listShareLinks(db, owner.data.ownerId, { versionId: row.id }))
    : [];
  const share = await getTranslations("share");

  const preview = doc ? <ResumePreview doc={doc} items={bank.items} /> : null;
  // Checked against the bank as it is now, which is what freezing will do.
  const verdict = doc && row.status === "draft" ? verifyResume(doc, bank) : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        {job ? (
          <Link
            href={`/jobs/${job.id}/resumes`}
            className="text-muted-foreground self-start rounded text-[13px] underline-offset-4 hover:underline"
          >
            {t("back")}
          </Link>
        ) : null}
        <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em] break-words">
          {job?.title ?? t("version", { n: row.version })}
        </h1>
        <p className="text-muted-foreground flex flex-wrap items-center gap-2">
          {[job?.company, t("version", { n: row.version })].filter(Boolean).join(" · ")}
          <Pill tone={row.status === "frozen" ? "good" : doc ? "warn" : "info"}>
            {t(`state.${doc ? row.status : "writing"}`)}
          </Pill>
        </p>
      </div>

      {!doc ? (
        <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
          <p role="status">{t("stillWriting")}</p>
          <a href={`/resumes/${row.id}`} className={buttonVariants({ variant: "outline" })}>
            {t("reload")}
          </a>
        </div>
      ) : verdict ? (
        <ResumeDraft
          key={row.id}
          id={row.id}
          doc={doc}
          revision={revisionOf(doc)}
          errors={verdict.errors}
          warnings={verdict.warnings}
        >
          {preview}
        </ResumeDraft>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-2">
            {preview}
            <p className="text-muted-foreground text-xs">{t("stored")}</p>
          </div>
          <aside className="flex flex-col gap-3">
            <p className="text-success flex items-center gap-1.5 text-[13px] font-medium">
              <Lock aria-hidden className="size-4" />
              {t("frozen")}
            </p>
            <a href={`/api/resume-versions/${row.id}/pdf`} download className={buttonVariants()}>
              <Download aria-hidden />
              {t("download")}
            </a>
            <CloneButton id={row.id} />
            <CriticPanel versionId={row.id} review={review} />
            <HumanReviews reviews={people} />
            <section
              aria-labelledby="share-title"
              className="bg-muted flex flex-col gap-3 rounded-xl p-3.5"
            >
              <h2 id="share-title" className="text-[13px] font-semibold">
                {share("title")}
              </h2>
              <ShareManager
                versions={[
                  {
                    id: row.id,
                    label: share("versionName", {
                      title: job?.title ?? share("untitled"),
                      n: row.version,
                    }),
                  },
                ]}
                links={links}
              />
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
