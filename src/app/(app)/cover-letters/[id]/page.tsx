import { Download, Lock } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { getLetter, letterRevision } from "@/features/cover-letters/service";
import { LetterDraft } from "@/features/cover-letters/ui/letter-draft";
import { LetterPreview } from "@/features/cover-letters/ui/preview";
import { getJob } from "@/features/jobs/service";
import { Pill } from "@/features/jobs/ui/pill";
import { getBank } from "@/features/profile/service";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";
import { verifyLetter } from "@/lib/verify/letter";

export default async function CoverLetterPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const letter = isUuid(id) ? await getLetter(db, owner.data.ownerId, id) : null;
  if (!letter) notFound();
  const { row, doc } = letter;
  const job = await getJob(db, owner.data.ownerId, row.jobId);
  if (!job) notFound();
  const t = await getTranslations("coverLetters");

  // Checked against the bank as it is now, which is what freezing will do.
  const verdict =
    doc && row.status === "draft"
      ? verifyLetter(doc, await getBank(db, owner.data.ownerId), job)
      : null;
  const preview = doc ? <LetterPreview doc={doc} /> : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Link
          href={`/jobs/${job.id}/resumes`}
          className="text-muted-foreground self-start rounded text-[13px] underline-offset-4 hover:underline"
        >
          {t("back")}
        </Link>
        <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em] break-words">
          {job.title}
        </h1>
        <p className="text-muted-foreground flex flex-wrap items-center gap-2">
          {[job.company, t("version", { n: row.version })].filter(Boolean).join(" · ")}
          <Pill tone={row.status === "frozen" ? "good" : doc ? "warn" : "info"}>
            {t(`state.${doc ? row.status : "writing"}`)}
          </Pill>
        </p>
      </div>

      {!doc ? (
        <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
          <p role="status">{t("stillWriting")}</p>
          <a href={`/cover-letters/${row.id}`} className={buttonVariants({ variant: "outline" })}>
            {t("reload")}
          </a>
        </div>
      ) : verdict ? (
        <LetterDraft
          key={row.id}
          id={row.id}
          doc={doc}
          revision={letterRevision(doc)}
          errors={verdict.errors}
          warnings={verdict.warnings}
        >
          {preview}
        </LetterDraft>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_15rem]">
          <div className="flex min-w-0 flex-col gap-2">
            {preview}
            <p className="text-muted-foreground text-xs">{t("stored")}</p>
          </div>
          <aside className="flex flex-col gap-3">
            <p className="text-success flex items-center gap-1.5 text-[13px] font-medium">
              <Lock aria-hidden className="size-4" />
              {t("frozen")}
            </p>
            <a href={`/api/cover-letters/${row.id}/pdf`} download className={buttonVariants()}>
              <Download aria-hidden />
              {t("download")}
            </a>
          </aside>
        </div>
      )}
    </div>
  );
}
