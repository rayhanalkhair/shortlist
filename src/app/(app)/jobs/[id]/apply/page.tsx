import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { CopyField } from "@/components/copy-field";
import { listAnswers } from "@/features/apply/answers/service";
import { ApplyActions } from "@/features/apply/ui/apply-actions";
import { WhyAnswers } from "@/features/apply/ui/why-answers";
import { getWhyAnswers } from "@/features/apply/why/service";
import { listLetters } from "@/features/cover-letters/service";
import { getJob } from "@/features/jobs/service";
import { listVersions } from "@/features/resumes/service";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

// The write button's action runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

/** The apply kit (S20). Opening it only reads; nothing changes until a button is pressed. */
export default async function JobApplyPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const { ownerId } = owner.data;
  const job = isUuid(id) ? await getJob(db, ownerId, id) : null;
  if (!job) notFound();

  // Both lists are newest first, and only a frozen document is offered for sending.
  const resume = (await listVersions(db, ownerId, job.id)).find((v) => v.row.status === "frozen");
  const letter = (await listLetters(db, ownerId, job.id)).find((l) => l.row.status === "frozen");
  const drafted = await getWhyAnswers(db, ownerId, job);
  const saved = await listAnswers(db, ownerId);
  const t = await getTranslations("apply");
  const appliedOn = job.appliedAt
    ? new Intl.DateTimeFormat(await getLocale(), {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      }).format(job.appliedAt)
    : null;

  const link = "text-primary rounded underline underline-offset-4";

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <ApplyActions jobId={job.id} status={job.status} appliedOn={appliedOn} />

      <section aria-labelledby="files-heading" className="flex flex-col items-start gap-2">
        <h2 id="files-heading" className="text-xl font-semibold tracking-tight">
          {t("files.title")}
        </h2>
        {resume ? (
          <a className={link} href={`/api/resume-versions/${resume.row.id}/pdf`}>
            {t("files.resume", { n: resume.row.version })}
          </a>
        ) : (
          <p className="text-muted-foreground">
            {t("files.noResume")}{" "}
            <Link href={`/jobs/${job.id}/resumes`} className={link}>
              {t("files.resumes")}
            </Link>
          </p>
        )}
        {letter ? (
          <a className={link} href={`/api/cover-letters/${letter.row.id}/pdf`}>
            {t("files.letter", { n: letter.row.version })}
          </a>
        ) : (
          <p className="text-muted-foreground">{t("files.noLetter")}</p>
        )}
      </section>

      <WhyAnswers jobId={job.id} answers={drafted} />

      <section aria-labelledby="saved-heading" className="flex flex-col gap-4">
        <h2 id="saved-heading" className="text-xl font-semibold tracking-tight">
          {t("saved.title")}
        </h2>
        {saved.length === 0 ? <p className="text-muted-foreground">{t("saved.none")}</p> : null}
        {saved.map((answer) => (
          <CopyField key={answer.id} label={answer.label} text={answer.text} />
        ))}
        <Link href="/settings/answers" className={`${link} self-start text-[13px]`}>
          {t("saved.manage")}
        </Link>
      </section>
    </div>
  );
}
