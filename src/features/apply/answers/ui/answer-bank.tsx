"use client";

import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { FormField } from "@/components/form-field";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRunner } from "@/features/profile/ui/use-runner";
import { createAnswer, deleteAnswer, editAnswer, reorderAnswer } from "../actions";
import { ANSWER_KEYS, LABEL_MAX, TEXT_MAX, type AnswerKey } from "../schema";

export interface AnswerView {
  id: string;
  key: AnswerKey;
  label: string;
  text: string;
}

function Problem({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-destructive text-[13px] font-medium">
      {message}
    </p>
  ) : null;
}

function AnswerRow({
  answer,
  position,
  total,
  announce,
  onDeleted,
}: {
  answer: AnswerView;
  position: number;
  total: number;
  announce: (message: string) => void;
  onDeleted: () => void;
}) {
  const t = useTranslations("settings.answers");
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [label, setLabel] = useState(answer.label);
  const [text, setText] = useState(answer.text);
  const { run, pending, error, setError } = useRunner();
  const editButton = useRef<HTMLButtonElement>(null);
  const moved = useRef<HTMLElement | null>(null);
  const wasEditing = useRef(false);

  // The form replaces the row, so give focus back to the button that opened it.
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    if (editing) document.getElementById(`${uid}-label`)?.focus();
    wasEditing.current = editing;
  }, [editing, uid]);

  // Reordering moves this row in the DOM, which can drop focus.
  useEffect(() => {
    if (moved.current && document.activeElement === document.body) moved.current.focus();
  }, [position]);

  const move = (direction: "up" | "down") => {
    moved.current = document.activeElement as HTMLElement | null;
    run(
      () => reorderAnswer({ id: answer.id, direction }),
      () => {
        const next = direction === "up" ? position - 1 : position + 1;
        announce(t("moved", { name: answer.label, position: next, total }));
      },
    );
  };

  if (editing) {
    return (
      <li className="border-t py-4">
        <form
          noValidate
          className="flex flex-col items-start gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending) return;
            run(
              () => editAnswer({ id: answer.id, edit: { label, text } }),
              () => {
                setEditing(false);
                announce(t("saved", { name: label }));
              },
            );
          }}
        >
          <div className="w-full">
            <FormField id={`${uid}-label`} label={t("label")}>
              <Input
                id={`${uid}-label`}
                maxLength={LABEL_MAX}
                value={label}
                onChange={(event) => {
                  setLabel(event.target.value);
                }}
              />
            </FormField>
          </div>
          <div className="w-full">
            <FormField id={`${uid}-text`} label={t("text")}>
              <Textarea
                id={`${uid}-text`}
                maxLength={TEXT_MAX}
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                }}
              />
            </FormField>
          </div>
          <Problem message={error} />
          <div className="flex gap-2">
            <Button type="submit" aria-disabled={pending}>
              {t("save")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setLabel(answer.label);
                setText(answer.text);
                setError(null);
                setEditing(false);
              }}
            >
              {t("cancel")}
            </Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-start gap-3 border-t py-4">
      <div className="min-w-48 flex-1">
        <h3 className="font-semibold break-words">{answer.label}</h3>
        <p className="text-muted-foreground break-words whitespace-pre-wrap">{answer.text}</p>
        {confirming ? null : <Problem message={error} />}
      </div>
      <div className="flex gap-0.5">
        <Button
          ref={editButton}
          variant="ghost"
          size="sm"
          className="max-sm:h-11"
          aria-label={t("editNamed", { name: answer.label })}
          onClick={() => {
            setError(null);
            // The server's copy may have changed since this row was first shown.
            setLabel(answer.label);
            setText(answer.text);
            setEditing(true);
          }}
        >
          <Pencil aria-hidden />
          {t("edit")}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="max-sm:size-11"
          aria-label={t("moveUp", { name: answer.label })}
          disabled={pending || position === 1}
          focusableWhenDisabled
          onClick={() => {
            move("up");
          }}
        >
          <ArrowUp aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="max-sm:size-11"
          aria-label={t("moveDown", { name: answer.label })}
          disabled={pending || position === total}
          focusableWhenDisabled
          onClick={() => {
            move("down");
          }}
        >
          <ArrowDown aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-destructive hover:bg-danger-soft max-sm:size-11"
          aria-label={t("deleteNamed", { name: answer.label })}
          disabled={pending}
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmTitle", { name: answer.label })}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <Problem message={error} />
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive-solid"
              disabled={pending}
              onClick={() => {
                run(
                  () => deleteAnswer({ id: answer.id }),
                  () => {
                    setConfirming(false);
                    announce(t("deleted", { name: answer.label }));
                    onDeleted();
                  },
                );
              }}
            >
              <Trash2 aria-hidden />
              {t("confirmYes")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

function AddAnswer({
  used,
  announce,
}: {
  used: ReadonlySet<AnswerKey>;
  announce: (message: string) => void;
}) {
  const t = useTranslations("settings.answers");
  const uid = useId();
  const [chosen, setChosen] = useState<AnswerKey | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [text, setText] = useState("");
  const { run, pending, error } = useRunner();

  const open = ANSWER_KEYS.filter((k) => k === "custom" || !used.has(k));
  const key = chosen && open.includes(chosen) ? chosen : (open[0] ?? "custom");
  // Until the person types a name, a fixed kind brings its own.
  const name = label ?? (key === "custom" ? "" : t(`keys.${key}`));

  return (
    <form
      noValidate
      aria-labelledby={`${uid}-title`}
      className="bg-muted flex flex-col items-start gap-3 rounded-xl p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        run(
          () => createAnswer({ key, label: name, text }),
          () => {
            setChosen(null);
            setLabel(null);
            setText("");
            announce(t("added", { name }));
            document.getElementById(`${uid}-key`)?.focus();
          },
        );
      }}
    >
      <h3 id={`${uid}-title`} className="text-base font-semibold">
        {t("addTitle")}
      </h3>
      <div className="w-full">
        <FormField id={`${uid}-key`} label={t("kind")}>
          <select
            id={`${uid}-key`}
            className="border-input bg-background focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-2.5 text-sm outline-none focus-visible:ring-3 max-sm:h-11"
            value={key}
            onChange={(event) => {
              setChosen(event.target.value as AnswerKey);
              setLabel(null);
            }}
          >
            {open.map((k) => (
              <option key={k} value={k}>
                {t(`keys.${k}`)}
              </option>
            ))}
          </select>
        </FormField>
      </div>
      <div className="w-full">
        <FormField id={`${uid}-label`} label={t("label")}>
          <Input
            id={`${uid}-label`}
            maxLength={LABEL_MAX}
            value={name}
            onChange={(event) => {
              setLabel(event.target.value);
            }}
          />
        </FormField>
      </div>
      <div className="w-full">
        <FormField id={`${uid}-text`} label={t("text")}>
          <Textarea
            id={`${uid}-text`}
            maxLength={TEXT_MAX}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
        </FormField>
      </div>
      <Problem message={error} />
      <Button type="submit" className="max-sm:h-11" aria-disabled={pending}>
        {t("add")}
      </Button>
    </form>
  );
}

export function AnswerBank({ answers }: { answers: AnswerView[] }) {
  const t = useTranslations("settings.answers");
  const [announcement, setAnnouncement] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <div className="flex flex-col gap-4">
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight">
        {t("title")}
      </h2>
      <p className="text-muted-foreground">{t("lead")}</p>
      <p role="status" className="text-muted-foreground text-[13px]">
        {announcement}
      </p>
      {answers.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        <ul className="flex flex-col">
          {answers.map((answer, i) => (
            <AnswerRow
              key={answer.id}
              answer={answer}
              position={i + 1}
              total={answers.length}
              announce={setAnnouncement}
              // The row and its button are gone.
              onDeleted={() => heading.current?.focus()}
            />
          ))}
        </ul>
      )}
      <AddAnswer used={new Set(answers.map((a) => a.key))} announce={setAnnouncement} />
    </div>
  );
}
