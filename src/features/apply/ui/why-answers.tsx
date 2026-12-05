"use client";

import { Pencil, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { CopyField } from "@/components/copy-field";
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
import { useRunner } from "@/features/profile/ui/use-runner";
import { editWhy, writeWhy } from "../why/actions";
import { WHY_MAX_CHARS } from "../why/schema";
import type { WhyAnswer } from "../why/service";

function Answer({ answer }: { answer: WhyAnswer }) {
  const t = useTranslations("apply.why");
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(answer.text);
  const [previous, setPrevious] = useState(answer.text);
  const [saved, setSaved] = useState(false);
  const { run, pending, error, setError } = useRunner();
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const label = t(`keys.${answer.key}`);
  const { errors, warnings } = answer.verdict;

  useEffect(() => {
    if (editing) document.getElementById(id)?.focus();
    else if (wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing, id]);

  if (editing) {
    return (
      <form
        noValidate
        className="flex flex-col items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (pending) return;
          run(
            () => editWhy({ id: answer.id, text, previous }),
            () => {
              setEditing(false);
              setSaved(true);
            },
          );
        }}
      >
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        <Textarea
          id={id}
          maxLength={WHY_MAX_CHARS}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
        {error ? <ActionError message={error} blocked={false} /> : null}
        <div className="flex gap-2">
          <Button type="submit" aria-disabled={pending}>
            {t("save")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setError(null);
              setEditing(false);
            }}
          >
            {t("cancel")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="w-full">
        <CopyField label={label} text={answer.text} blocked={errors.length > 0} />
      </div>
      {errors.length > 0 ? (
        <ActionError message={`${errors.join(" ")} ${t("fix")}`} blocked={false} />
      ) : null}
      {warnings.length > 0 ? (
        <p className="bg-warning-soft text-warning rounded-lg px-3 py-2 text-[13px]">
          {t("check", { terms: warnings.map((w) => `"${w}"`).join(", ") })}
        </p>
      ) : null}
      <Button
        ref={editButton}
        variant="ghost"
        size="sm"
        className="max-sm:h-11"
        aria-label={t("editNamed", { name: label })}
        onClick={() => {
          setText(answer.text);
          setPrevious(answer.text);
          setSaved(false);
          setEditing(true);
        }}
      >
        <Pencil aria-hidden />
        {t("edit")}
      </Button>
      <p role="status" className="text-muted-foreground text-xs">
        {saved ? t("saved") : ""}
      </p>
    </div>
  );
}

export function WhyAnswers({ jobId, answers }: { jobId: string; answers: WhyAnswer[] }) {
  const t = useTranslations("apply.why");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const [written, setWritten] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const edited = answers.some((a) => a.source === "edited");

  const write = (replaceEdited: boolean) => {
    if (pending) return;
    setError(null);
    setWritten(false);
    startTransition(async () => {
      try {
        const result = await writeWhy({ jobId, replaceEdited });
        if (result.ok) setWritten(true);
        else if (result.error.code === "unauthorized") router.replace("/sign-in");
        else setError({ message: result.error.message, blocked: result.error.code === "limit" });
        router.refresh();
      } catch {
        setError({ message: tErr("generic"), blocked: false });
      }
    });
  };

  return (
    <section aria-labelledby="why-heading" className="flex flex-col gap-4">
      <h2 id="why-heading" className="text-xl font-semibold tracking-tight">
        {t("title")}
      </h2>
      {answers.length === 0 ? <p className="text-muted-foreground">{t("none")}</p> : null}
      {answers.map((answer) => (
        <Answer key={answer.id} answer={answer} />
      ))}
      <div className="flex flex-col items-start gap-2">
        {error ? <ActionError {...error} /> : null}
        <Button
          variant={answers.length > 0 ? "outline" : "default"}
          className="max-sm:h-11"
          aria-disabled={pending}
          aria-busy={pending}
          onClick={() => {
            if (edited) setConfirming(true);
            else write(false);
          }}
        >
          <Sparkles aria-hidden />
          {pending ? t("writing") : answers.length > 0 ? t("again") : t("write")}
        </Button>
        <p className="text-muted-foreground text-xs">{t("uses")}</p>
        <p role="status" className="sr-only">
          {pending ? t("writing") : written ? t("written") : ""}
        </p>
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirming(false);
                write(true);
              }}
            >
              {t("confirmYes")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
