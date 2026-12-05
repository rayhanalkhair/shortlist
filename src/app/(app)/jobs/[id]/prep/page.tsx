import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getLatestFit } from "@/features/fit/service";
import { getJob } from "@/features/jobs/service";
import { getQuestions } from "@/features/prep/questions/service";
import { QuestionList } from "@/features/prep/questions/ui/question-list";
import { WriteQuestionsButton } from "@/features/prep/questions/ui/write-button";
import { listStories } from "@/features/prep/stories/service";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

// The write button's action runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function JobPrepPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const job = isUuid(id) ? await getJob(db, owner.data.ownerId, id) : null;
  if (!job) notFound();

  const { set, writing } = await getQuestions(db, owner.data.ownerId, job.id);
  const approved = (await listStories(db, owner.data.ownerId)).filter((s) => s.approved);
  const stories = new Map(approved.map((s) => [s.row.id, s.row.title]));
  const hasFit = (await getLatestFit(db, owner.data.ownerId, job.id)) !== null;
  const t = await getTranslations("questions");
  const date = new Intl.DateTimeFormat(await getLocale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });

  const bankLink = (
    <Link href="/prep/stories" className="text-primary rounded text-[13px] underline">
      {t("bank")}
    </Link>
  );
  const busy = writing ? (
    <p role="status" className="bg-ai-soft text-ai rounded-lg px-3 py-2.5 text-[13px]">
      {t("stillWriting")}{" "}
      <a href={`/jobs/${job.id}/prep`} className="rounded underline">
        {t("reload")}
      </a>
    </p>
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      {busy}
      {/* The button keeps its place in both states, so it keeps focus and its announcement. */}
      <div
        className={
          set ? "flex flex-col gap-3" : "bg-muted flex flex-col items-start gap-3 rounded-2xl p-6"
        }
      >
        {set ? null : (
          <div className="flex flex-col gap-3">
            <h2 className="text-xl font-semibold tracking-tight">{t("empty.title")}</h2>
            <p className="text-muted-foreground">{t("empty.text")}</p>
            {hasFit ? null : <p className="text-muted-foreground">{t("empty.noFit")}</p>}
          </div>
        )}
        <WriteQuestionsButton jobId={job.id} again={set !== null} />
        {set ? (
          <p className="text-muted-foreground text-xs">
            {t("made", { date: date.format(set.createdAt) })} {bankLink}
          </p>
        ) : (
          bankLink
        )}
      </div>
      {set ? (
        <Link href={`/jobs/${job.id}/mock`} className="text-primary self-start rounded underline">
          {t("mock")}
        </Link>
      ) : null}
      {set ? <QuestionList questions={set.questions} stories={stories} /> : null}
    </div>
  );
}
