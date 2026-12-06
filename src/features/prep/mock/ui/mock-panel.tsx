"use client";

import { ArrowRight, Play, Send, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { VoiceAnswer } from "./voice/voice-answer";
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
  /** An answer the server would not take because the interview moved on. Kept to copy. */
  const [unsent, setUnsent] = useState("");
  const [abandoning, setAbandoning] = useState(false);
  /** Open "save as story" forms. Anything that would unmount them waits. */
  const [forms, setForms] = useState(0);
  const onForm = useCallback((change: number) => {
    setForms((n) => n + change);
  }, []);
  const stateHeading = useRef<HTMLHeadingElement>(null);
  const feedbackHeading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  const open = session?.status === "active" && openId === session.id;
  const turns = session?.turns ?? [];
  const last = turns.at(-1);
  const reading = open && last !== undefined && turns.length > seen;
  const next = session?.next ?? null;
  const key = `${session?.id ?? ""}:${String(next?.seq ?? 0)}`;
  const answer = draft.key === key ? draft.text : "";

  // Whenever the screen changes under the person, focus goes to what is new. Not on first load.
  const screen = !session
    ? "ready"
    : session.status !== "active"
      ? session.status
      : !open
        ? "offer"
        : reading
          ? `feedback:${String(turns.length)}`
          : `question:${key}`;
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    const target = reading ? feedbackHeading : field.current ? field : stateHeading;
    target.current?.focus();
  }, [screen, reading]);

  function run<T>(
    what: Doing,
    action: () => Promise<Result<T>>,
    done: (data: T) => void,
    refused?: () => void,
  ) {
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
          if (result.error.code === "conflict") {
            refused?.();
            router.refresh();
          }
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
  const problem = (
    <>
      {error ? <ActionError {...error} /> : null}
      {unsent ? (
        <div className="bg-warning-soft text-warning self-stretch rounded-lg px-3 py-2.5 text-[13px]">
          <p className="font-medium">{t("unsent")}</p>
          <p className="break-words whitespace-pre-wrap">{unsent}</p>
        </div>
      ) : null}
    </>
  );

  const start = () => {
    run(
      "start",
      () => startMock({ jobId }),
      (data) => {
        setSeen(0);
        setUnsent("");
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
        <h3
          ref={stateHeading}
          tabIndex={-1}
          className="rounded text-xl font-semibold tracking-tight"
        >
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
        <h3
          ref={stateHeading}
          tabIndex={-1}
          className="rounded text-xl font-semibold tracking-tight"
        >
          {t("abandoned.title")}
        </h3>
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
        <Summary session={session} items={items} heading={stateHeading} onForm={onForm} />
        {problem}
        {forms > 0 ? null : <div className="flex flex-wrap gap-2">{startButton(t("again"))}</div>}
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
        <h3
          ref={stateHeading}
          tabIndex={-1}
          className="rounded text-xl font-semibold tracking-tight"
        >
          {t("resume.title")}
        </h3>
        <p className="text-muted-foreground">{t("resume.text", { count: turns.length })}</p>
        {problem}
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              setError(null);
              // The last answer's feedback may never have been read.
              setSeen(Math.max(0, turns.length - 1));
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
              setAbandoning(true);
            }}
          >
            {t("resume.abandon")}
          </Button>
        </div>
        <AlertDialog open={abandoning} onOpenChange={setAbandoning}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("abandonTitle")}</AlertDialogTitle>
              <AlertDialogDescription>{t("abandonBody")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive-solid"
                onClick={() => {
                  setAbandoning(false);
                  run(
                    "abandon",
                    () => abandonMock({ sessionId }),
                    () => undefined,
                  );
                }}
              >
                {t("abandonYes")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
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
          if (!reading && answer.trim()) {
            setError({ message: t("sendFirst"), blocked: false });
            return;
          }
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
          <div className={forms > 0 ? "hidden" : "flex flex-wrap gap-2"}>
            {next ? (
              <Button
                onClick={() => {
                  setError(null);
                  setUnsent("");
                  setSeen(turns.length);
                }}
              >
                {t("next")}
                <ArrowRight aria-hidden />
              </Button>
            ) : null}
            {finishButton(next === null)}
          </div>
          <SaveAsStory key={last.id} turn={last} items={items} onForm={onForm} />
        </FeedbackCard>
        {status}
      </div>
    );
  }

  if (next === null) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h3
          ref={stateHeading}
          tabIndex={-1}
          className="rounded text-xl font-semibold tracking-tight"
        >
          {t("done")}
        </h3>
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
      (data) => {
        setUnsent(data.ignored ? answer : "");
      },
      () => {
        setUnsent(answer);
      },
    );
  };
  const over = answer.length > ANSWER_MAX_CHARS;
  /** Spoken words join what is already typed, in the box where they can be corrected. */
  const addTranscript = (text: string) => {
    // Read what is in the box now, not when recording began: the person may have typed since.
    setDraft((prev) => {
      const current = prev.key === key ? prev.text : "";
      return { key, text: current.trim() ? `${current.trimEnd()} ${text}` : text };
    });
    requestAnimationFrame(() => field.current?.focus());
  };

  return (
    <div className="flex flex-col gap-4">
      {progress(next.number)}
      {question(next.question, t(`kind.${next.kind}`), next.isFollowUp)}
      <VoiceAnswer
        key={next.seq}
        sessionId={sessionId}
        seq={next.seq}
        question={next.question}
        disabled={pending}
        onTranscript={addTranscript}
      />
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
