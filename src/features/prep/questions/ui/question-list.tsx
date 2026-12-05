import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Pill } from "@/features/jobs/ui/pill";
import type { InterviewQuestion } from "@/lib/db/schema/prep";
import { QUESTION_KINDS } from "../schema";

/** The questions grouped by kind. `stories` holds the approved stories that still exist, by id. */
export async function QuestionList({
  questions,
  stories,
}: {
  questions: InterviewQuestion[];
  stories: Map<string, string>;
}) {
  const t = await getTranslations("questions");

  return (
    <div className="flex flex-col gap-7">
      {QUESTION_KINDS.map((kind) => {
        const group = questions.filter((q) => q.kind === kind);
        if (group.length === 0) return null;
        return (
          <section key={kind} aria-labelledby={`kind-${kind}`}>
            <h2 id={`kind-${kind}`} className="text-xl font-semibold tracking-tight">
              {t(`kind.${kind}`)}
            </h2>
            <ul className="flex flex-col">
              {group.map((q, i) => {
                const linked = q.storyIds.flatMap((id) => {
                  const title = stories.get(id);
                  return title ? [{ id, title }] : [];
                });
                return (
                  <li key={i} className="flex flex-col items-start gap-1.5 border-t py-3">
                    {/* The AI writes in English, whatever the interface language is. */}
                    <p lang="en" className="font-medium break-words">
                      {q.text}
                    </p>
                    <p className="text-muted-foreground text-[13px] break-words">
                      {t("why")}: <span lang="en">{q.why}</span>
                    </p>
                    {q.gap ? (
                      <p className="bg-warning-soft text-warning rounded-md px-2 py-0.5 text-xs break-words">
                        {t("gap", { gap: q.gap })}
                      </p>
                    ) : null}
                    {linked.length > 0 ? (
                      <p className="flex flex-wrap items-center gap-2 text-[13px]">
                        <Pill tone="teal">{t("stories")}</Pill>
                        {linked.map((story) => (
                          <Link
                            key={story.id}
                            href={`/prep/stories#story-${story.id}`}
                            className="text-primary rounded break-words underline underline-offset-4"
                          >
                            {story.title}
                          </Link>
                        ))}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
