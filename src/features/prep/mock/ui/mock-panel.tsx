"use client";

import { ArrowRight, Play, Send, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Pill } from "@/features/jobs/ui/pill";
import type { ItemChoice } from "@/features/prep/stories/ui/item-picker";
import type { Result } from "@/lib/result";
import { abandonMock, answerQuestion, finishMock, startMock } from "../actions";
import { ANSWER_MAX_CHARS } from "../schema";
import { FeedbackCard } from "./feedback-card";
import { SaveAsStory } from "./save-as-story";
import { Summary } from "./summary";
import type { SessionView } from "./view";

type Doing = "start" | "abandon" | "answer" | "finish";

/** The whole interview on one screen: start, resume or abandon, answer, read, finish. */
export function MockPanel({
  jobId,
  hasQuestions,
  session,
  items,
}: {
  jobId: string;
  hasQuestions: boolean;
  session: SessionView | null;
  /** The profile entries a saved answer may draw on. */
  items: ItemChoice[];
}) {
  const t = useTranslations("mock");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState<Doing | null>(null);
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  /** The session this visit started or resumed. A page load asks first. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** Answers whose feedback has been left behind. */
  const [seen, setSeen] = useState(0);
  const [draft, setDraft] = useState({ key: "", text: "" });
  const feedbackHeading = useRef<HTMLHeadingElement>(null);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  const open = session?.status === "active" && openId === session.id;
  const turns = session?.turns ?? [];
  const last = turns.at(-1);
  const reading = open && last !== undefined && turns.length > seen;
  const next = session?.next ?? null;
  const key = `${session?.id ?? ""}:${String(next?.seq ?? 0)}`;
  const answer = draft.key === key ? draft.text : "";

  useEffect(() => {
    if (reading) feedbackHeading.current?.focus();
    else if (open) field.current?.focus();
  }, [open, reading, key]);

  const finished = session?.status === "finished";
  const wasFinished = useRef(finished);
  useEffect(() => {
    if (finished && !wasFinished.current) summaryHeading.current?.focus();
    wasFinished.current = finished;
  }, [finished]);

  function run<T>(what: Doing, action: () => Promise<Result<T>>, done: (data: T) => void) {
    if (pending) return;
    setError(null);
    setDoing(what);
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          if (result.error.code === "unauthorized") {
            router.replace("/sign-in");
            return;
          }
          setError({ message: result.error.message, blocked: result.error.code === "limit" });
          // The session may have moved on elsewhere: show what is true now.
          if (result.error.code === "conflict") router.refresh();
          return;
        }
        done(result.data);
        router.refresh();
      } catch {
        setError({ message: tErr("generic"), blocked: false });
      }
    });
  }

  const busy = (what: Doing) => pending && doing === what;
  const status = (
    <p role="status" className="sr-only">
      {pending && doing ? t(`doing.${doing}`) : ""}
    </p>
  );
  const problem = error ? <ActionError {...error} /> : null;

  const start = () => {
    run(
      "start",
      () => startMock({ jobId }),
      (data) => {
        setSeen(0);
        // An existing session is offered instead of entered.
        setOpenId(data.existing ? null : data.id);
      },
    );
  };
  const startButton = (label: string) => (
    <Button aria-disabled={pending} aria-busy={busy("start")} onClick={start}>
      <Play aria-hidden />
      {label}
    </Button>
  );

  if (session === null) {
    return (
      <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
        <h3 className="text-xl font-semibold tracking-tight">
          {t(hasQuestions ? "ready.title" : "empty.title")}
        </h3>
        <p className="text-muted-foreground">{t(hasQuestions ? "ready.text" : "empty.text")}</p>
        {problem}
        {hasQuestions ? (
          startButton(t("start"))
        ) : (
          <Link href={`/jobs/${jobId}/prep`} className="text-primary rounded underline">
            {t("empty.link")}
          </Link>
        )}
        {status}
      </div>
    );
  }

  if (session.status === "abandoned") {
    return (
      <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
        <h3 className="text-xl font-semibold tracking-tight">{t("abandoned.title")}</h3>
        <p className="text-muted-foreground">{t("abandoned.text")}</p>
        {problem}
        {startButton(t("start"))}
        {status}
      </div>
    );
  }

  if (session.status === "finished") {
    return (
      <div className="flex flex-col gap-5">
        <Summary session={session} items={items} heading={summaryHeading} />
        {problem}
        <div className="flex flex-wrap gap-2">{startButton(t("again"))}</div>
        {status}
      </div>
    );
  }

  const sessionId = session.id;
  const progress = (number: number) => (
    <p className="text-muted-foreground text-[13px]">
      {t("progress", { number, total: session.total })}
    </p>
  );

  if (!open) {
    return (
      <div className="bg-muted flex flex-col items-start gap-3 rounded-2xl p-6">
        <h3 className="text-xl font-semibold tracking-tight">{t("resume.title")}</h3>
        <p className="text-muted-foreground">{t("resume.text", { count: turns.length })}</p>
        {problem}
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              setError(null);
              setSeen(turns.length);
              setOpenId(sessionId);
            }}
          >
            <Play aria-hidden />
            {t("resume.go")}
          </Button>
          <Button
            variant="outline"
            aria-disabled={pending}
            aria-busy={busy("abandon")}
            onClick={() => {
              run(
                "abandon",
                () => abandonMock({ sessionId }),
                () => undefined,
              );
            }}
          >
            {t("resume.abandon")}
          </Button>
        </div>
        {status}
      </div>
    );
  }

  const finishButton = (primary: boolean) =>
    turns.length === 0 ? null : (
      <Button
        variant={primary ? "default" : "outline"}
        aria-disabled={pending}
        aria-busy={busy("finish")}
        onClick={() => {
          run(
            "finish",
            () => finishMock({ sessionId }),
            () => undefined,
          );
        }}
      >
        <Sparkles aria-hidden />
        {busy("finish") ? t("doing.finish") : t(primary ? "finishLast" : "finish")}
      </Button>
    );

  const question = (text: string, kind: string | null, isFollowUp: boolean) => (
    <div className="bg-muted flex flex-col items-start gap-2 rounded-2xl p-5">
      <Pill tone={isFollowUp ? "warn" : "teal"}>{isFollowUp ? t("followUp") : kind}</Pill>
      {/* The AI writes in English, whatever the interface language is. */}
      <p id="question" lang="en" className="text-xl font-semibold tracking-tight break-words">
        {text}
      </p>
    </div>
  );

  if (reading) {
    return (
      <div className="flex flex-col gap-4">
        {progress(last.number)}
        {question(last.question, t("asked"), last.isFollowUp)}
        <FeedbackCard turn={last} heading={feedbackHeading}>
          {problem}
          <div className="flex flex-wrap gap-2">
            {next ? (
              <Button
                onClick={() => {
                  setError(null);
                  setSeen(turns.length);
                }}
              >
                {t("next")}
                <ArrowRight aria-hidden />
              </Button>
            ) : null}
            {finishButton(next === null)}
          </div>
          <SaveAsStory key={last.id} turn={last} items={items} />
        </FeedbackCard>
        {status}
      </div>
    );
  }

  if (next === null) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h3 className="text-xl font-semibold tracking-tight">{t("done")}</h3>
        {problem}
        {finishButton(true)}
        {status}
      </div>
    );
  }

  const send = () => {
    run(
      "answer",
      () => answerQuestion({ sessionId, seq: next.seq, answer }),
      () => undefined,
    );
  };
  const over = answer.length > ANSWER_MAX_CHARS;

  return (
    <div className="flex flex-col gap-4">
      {progress(next.number)}
      {question(next.question, t(`kind.${next.kind}`), next.isFollowUp)}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="answer" className="text-sm font-medium">
          {t("answer")}
        </label>
        <Textarea
          id="answer"
          ref={field}
          className="min-h-40"
          aria-describedby="question answer-hint answer-count"
          value={answer}
          readOnly={busy("answer")}
          onChange={(e) => {
            setDraft({ key, text: e.target.value });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="flex flex-wrap justify-between gap-2 text-xs">
          <span id="answer-hint" className="text-muted-foreground">
            {t("keys")}
          </span>
          <span
            id="answer-count"
            className={over ? "text-destructive font-medium" : "text-muted-foreground"}
          >
            {t("count", { used: answer.length, max: ANSWER_MAX_CHARS })}
          </span>
        </div>
      </div>
      {problem}
      <div className="flex flex-wrap gap-2">
        <Button aria-disabled={pending} aria-busy={busy("answer")} onClick={send}>
          <Send aria-hidden />
          {busy("answer") ? t("doing.answer") : t("submit")}
        </Button>
        {finishButton(false)}
      </div>
      <p className="text-muted-foreground text-xs">{t("uses")}</p>
      {status}
    </div>
  );
}
