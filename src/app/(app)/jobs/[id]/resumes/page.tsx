import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { listLetters } from "@/features/cover-letters/service";
import { WriteLetterButton } from "@/features/cover-letters/ui/write-button";
import { getLatestFit } from "@/features/fit/service";
import { getJob } from "@/features/jobs/service";
import { JobHeader } from "@/features/jobs/ui/job-header";
import { CoverLetters, Versions } from "@/features/jobs/ui/versions";
import { listVersions } from "@/features/resumes/service";
import { TailorButton } from "@/features/resumes/ui/tailor-button";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

// The tailor and cover letter actions run AI calls (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function JobResumesPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const job = isUuid(id) ? await getJob(db, owner.data.ownerId, id) : null;
  if (!job) notFound();

  const latest = await getLatestFit(db, owner.data.ownerId, job.id);
  const versions = await listVersions(db, owner.data.ownerId, job.id);
  const letters = await listLetters(db, owner.data.ownerId, job.id);
  const frozen = versions.some((v) => v.row.status === "frozen");
  const t = await getTranslations("resumes");
  const tl = await getTranslations("coverLetters");

  return (
    <div className="flex flex-col gap-6">
      <JobHeader job={job} score={latest?.fit.score ?? null} tab="resumes" />
      {versions.length > 0 ? (
        <>
          <TailorButton jobId={job.id} again />
          <Versions versions={versions} />
        </>
      ) : (
        <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
          <h2 className="text-xl font-semibold tracking-tight">{t("empty.title")}</h2>
          <p className="text-muted-foreground">{t("empty.text")}</p>
          <TailorButton jobId={job.id} again={false} />
          <Link
            href="/profile"
            className="text-primary rounded text-[13px] underline underline-offset-4"
          >
            {t("empty.profile")}
          </Link>
        </div>
      )}

      {letters.length > 0 ? (
        <>
          <CoverLetters letters={letters} />
          {frozen ? <WriteLetterButton jobId={job.id} again /> : null}
        </>
      ) : versions.length > 0 ? (
        <section aria-labelledby="letter-empty" className="flex flex-col items-start gap-3">
          <h2 id="letter-empty" className="text-xl font-semibold tracking-tight">
            {tl("list")}
          </h2>
          <p className="text-muted-foreground">{frozen ? tl("empty") : tl("needsResume")}</p>
          {frozen ? <WriteLetterButton jobId={job.id} again={false} /> : null}
        </section>
      ) : null}
    </div>
  );
}
