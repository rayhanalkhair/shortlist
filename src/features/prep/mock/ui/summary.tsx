"use client";

import { useTranslations } from "next-intl";
import type { Ref } from "react";
import type { ItemChoice } from "@/features/prep/stories/ui/item-picker";
import { FeedbackBody } from "./feedback-card";
import { SaveAsStory } from "./save-as-story";
import type { SessionView } from "./view";

/** A finished session: readiness, the top fixes and what was said. */
export function Summary({
  session,
  items,
  heading,
  onForm,
}: {
  session: SessionView;
  items: ItemChoice[];
  heading: Ref<HTMLHeadingElement>;
  onForm: (change: number) => void;
}) {
  const t = useTranslations("mock.summary");
  const summary = session.summary;
  if (!summary) return null;
  return (
    <div className="flex flex-col gap-5">
      <div className="bg-muted flex flex-col gap-1.5 rounded-2xl p-6">
        <h3 ref={heading} tabIndex={-1} className="rounded text-xl font-semibold tracking-tight">
          {t("readiness", { level: t(`level.${summary.readiness}`) })}
        </h3>
        <p lang="en" className="text-muted-foreground break-words">
          {summary.overall}
        </p>
      </div>
      {summary.top3Fixes.length > 0 ? (
        <section aria-labelledby="top-fixes">
          <h3 id="top-fixes" className="text-base font-semibold tracking-tight">
            {t("fixes")}
          </h3>
          <ol className="list-decimal pl-5">
            {summary.top3Fixes.map((fix, i) => (
              <li key={i} lang="en" className="py-1 break-words">
                {fix}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <section aria-labelledby="your-answers">
        <h3 id="your-answers" className="text-base font-semibold tracking-tight">
          {t("answers")}
        </h3>
        <ul className="flex flex-col">
          {session.turns.map((turn) => (
            <li key={turn.id} className="flex flex-col items-start gap-1.5 border-t py-3">
              <p lang="en" className="font-medium break-words">
                {turn.question}
              </p>
              <p className="text-muted-foreground text-[13px] break-words whitespace-pre-wrap">
                {turn.answer}
              </p>
              <details className="self-stretch">
                <summary className="text-primary cursor-pointer rounded text-[13px] underline">
                  {t("feedback")}
                </summary>
                <div className="flex flex-col gap-3 pt-3">
                  <FeedbackBody turn={turn} />
                </div>
              </details>
              <SaveAsStory turn={turn} items={items} onForm={onForm} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
