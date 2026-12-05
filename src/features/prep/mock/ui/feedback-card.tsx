"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode, Ref } from "react";
import { Pill } from "@/features/jobs/ui/pill";
import type { TurnView } from "./view";

function Score({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex justify-between gap-2 text-[13px]">
        <span className="font-medium">{label}</span>
        <span className="font-semibold">{value} / 5</span>
      </p>
      <div aria-hidden className="bg-muted h-1.5 overflow-hidden rounded-full">
        <div className="bg-ai h-full" style={{ width: `${String(value * 20)}%` }} />
      </div>
    </div>
  );
}

function Points({ label, points, tone }: { label: string; points: string[]; tone: string }) {
  if (points.length === 0) return null;
  return (
    <div className={`rounded-lg px-3 py-2.5 text-[13px] ${tone}`}>
      <p className="font-semibold">{label}</p>
      <ul className="list-disc pl-4">
        {points.map((point, i) => (
          <li key={i} lang="en" className="break-words">
            {point}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Scores, points and hints of one answer. */
export function FeedbackBody({ turn }: { turn: TurnView }) {
  const t = useTranslations("mock.feedback");
  const { feedback, suggestedStory } = turn;
  return (
    <>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Score label={t("structure")} value={feedback.structure} />
        <Score label={t("specificity")} value={feedback.specificity} />
      </div>
      <Points label={t("strengths")} points={feedback.strengths} tone="bg-muted" />
      <Points label={t("fixes")} points={feedback.fixes} tone="bg-warning-soft text-warning" />
      {suggestedStory ? (
        <p className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-muted-foreground">{t("story")}</span>
          <Link
            href={`/prep/stories#story-${suggestedStory.id}`}
            className="text-primary rounded break-words underline underline-offset-4"
          >
            {suggestedStory.title}
          </Link>
        </p>
      ) : null}
      {feedback.rewriteHint ? (
        <p className="text-muted-foreground text-[13px] break-words">
          <span className="text-foreground font-semibold">{t("hint")}</span>{" "}
          <span lang="en">{feedback.rewriteHint}</span>
        </p>
      ) : null}
    </>
  );
}

/** What the AI made of one answer. `children` are the buttons under it. */
export function FeedbackCard({
  turn,
  heading,
  children,
}: {
  turn: TurnView;
  heading: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  const t = useTranslations("mock.feedback");
  const { feedback } = turn;
  return (
    <section aria-labelledby="feedback" className="flex flex-col gap-3.5 rounded-xl border p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="feedback"
          ref={heading}
          tabIndex={-1}
          className="rounded text-base font-semibold tracking-tight"
        >
          {t("heading")}
        </h3>
        <Pill tone="plain">{t(`length.${feedback.length}`)}</Pill>
      </div>
      <FeedbackBody turn={turn} />
      {children}
    </section>
  );
}
