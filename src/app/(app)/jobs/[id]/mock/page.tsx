import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getJob } from "@/features/jobs/service";
import { getMock, type MockView } from "@/features/prep/mock/service";
import { MockPanel } from "@/features/prep/mock/ui/mock-panel";
import type { SessionView } from "@/features/prep/mock/ui/view";
import { listStories } from "@/features/prep/stories/service";
import { getBank } from "@/features/profile/service";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

// Answering and finishing run the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

function toView(mock: MockView, stories: Map<string, string>): SessionView | null {
  const { session, script, turns, next } = mock;
  if (!session) return null;
  let number = 0;
  return {
    id: session.id,
    status: session.status,
    summary: session.summary,
    total: script.length,
    next: next && {
      seq: next.seq,
      question: next.question,
      isFollowUp: next.isFollowUp,
      number: next.number,
      kind: next.source.kind,
    },
    turns: turns.flatMap((turn) => {
      if (!turn.isFollowUp) number += 1;
      if (!turn.feedback) return [];
      const id = turn.feedback.suggestedStoryId;
      const title = id ? stories.get(id) : undefined;
      return [
        {
          id: turn.id,
          question: turn.question,
          isFollowUp: turn.isFollowUp,
          number,
          answer: turn.answer ?? "",
          feedback: turn.feedback,
          suggestedStory: id && title ? { id, title } : null,
        },
      ];
    }),
  };
}

export default async function JobMockPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const job = isUuid(id) ? await getJob(db, owner.data.ownerId, id) : null;
  if (!job) notFound();

  const mock = await getMock(db, owner.data.ownerId, job.id);
  const approved = (await listStories(db, owner.data.ownerId)).filter((s) => s.approved);
  const stories = new Map(approved.map((s) => [s.row.id, s.row.title]));
  const bank = await getBank(db, owner.data.ownerId);
  const items = bank.items.map((i) => ({
    id: i.id,
    label: [i.title, i.org].filter(Boolean).join(", "),
  }));
  const t = await getTranslations("mock");

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link
        href={`/jobs/${job.id}/prep`}
        className="text-muted-foreground flex items-center gap-1.5 self-start rounded text-[13px]"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t("back")}
      </Link>
      <h2 className="text-2xl font-semibold tracking-tight">{t("heading")}</h2>
      <MockPanel
        jobId={job.id}
        hasQuestions={mock.hasQuestions}
        session={toView(mock, stories)}
        items={items}
      />
    </div>
  );
}
