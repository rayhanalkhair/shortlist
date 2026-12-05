"use client";

import { Check, Pencil, Trash2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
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
import { Pill } from "@/features/jobs/ui/pill";
import { useRunner } from "@/features/profile/ui/use-runner";
import { confirmStory, removeStory } from "../actions";
import type { ItemChoice } from "./item-picker";
import { StoryForm, type StoryValues } from "./story-form";

export interface StoryView {
  id: string;
  status: "draft" | "approved" | "review";
  revision: string;
  values: StoryValues;
  errors: string[];
  warnings: string[];
  fromAnswer: boolean;
}

const PARTS = ["situation", "task", "action", "result"] as const;

export function StoryCard({ story, items }: { story: StoryView; items: ItemChoice[] }) {
  const t = useTranslations("stories");
  const router = useRouter();
  const { run, pending, error, setError } = useRunner();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Confirmations belong to the content they were given for.
  const [ticked, setTicked] = useState({ revision: story.revision, terms: [] as string[] });
  const confirmed = ticked.revision === story.revision ? ticked.terms : [];
  const editButton = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState("");
  const wasEditing = useRef(false);

  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const { title } = story.values;
  const close = () => {
    setEditing(false);
  };

  if (editing) {
    return (
      <li id={`story-${story.id}`}>
        <StoryForm
          items={items}
          existing={{ id: story.id, revision: story.revision, values: story.values }}
          done={() => {
            close();
            router.refresh();
          }}
          cancel={close}
        />
      </li>
    );
  }

  const approved = story.status === "approved";
  const ready = story.errors.length === 0 && story.warnings.every((w) => confirmed.includes(w));
  const linked = items.filter((i) => story.values.itemIds.includes(i.id));

  return (
    <li id={`story-${story.id}`} className="border-t py-5">
      <article aria-labelledby={`story-title-${story.id}`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3
            id={`story-title-${story.id}`}
            className="min-w-0 text-base font-semibold tracking-tight break-words"
          >
            {title}
          </h3>
          <Pill tone={approved ? "good" : "warn"}>{t(`status.${story.status}`)}</Pill>
        </div>
        <dl className="flex flex-col gap-2 break-words">
          {PARTS.filter((part) => story.values[part]).map((part) => (
            <div key={part}>
              <dt className="text-muted-foreground text-xs font-medium">{t(`form.${part}`)}</dt>
              <dd>{story.values[part]}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground text-xs break-words">
          {linked.length > 0
            ? t("basedOn", { entries: linked.map((i) => i.label).join("; ") })
            : t("noEntries")}
          {story.fromAnswer ? ` ${t("fromAnswer")}` : null}
        </p>
        {story.values.tags.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {story.values.tags.map((tag) => (
              <li
                key={tag}
                className="bg-muted text-muted-foreground rounded-full px-2.5 py-0.5 text-xs"
              >
                {tag}
              </li>
            ))}
          </ul>
        ) : null}

        {story.errors.length > 0 ? (
          <div className="bg-danger-soft text-destructive rounded-lg px-3 py-2.5 text-[13px]">
            <p className="font-medium">{t("problems")}</p>
            <ul className="list-disc pl-4">
              {story.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {approved
          ? null
          : story.warnings.map((term) => (
              <div
                key={term}
                className="bg-warning-soft text-warning rounded-lg px-3 py-2.5 text-[13px]"
              >
                <p className="flex gap-2">
                  <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0 break-words">{t("warning", { term })}</span>
                </p>
                <label className="mt-1.5 flex min-h-10 cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    className="accent-primary size-[18px] shrink-0"
                    checked={confirmed.includes(term)}
                    onChange={(e) => {
                      const terms = e.target.checked
                        ? [...confirmed, term]
                        : confirmed.filter((w) => w !== term);
                      setTicked({ revision: story.revision, terms });
                    }}
                  />
                  <span className="min-w-0 break-words">{t("confirm", { term })}</span>
                </label>
              </div>
            ))}
        {error && !deleting ? (
          <p role="alert" className="text-destructive text-[13px] font-medium">
            {error}
          </p>
        ) : null}

        <p role="status" className="sr-only">
          {notice}
        </p>
        <div className="flex flex-wrap gap-2">
          {approved ? null : (
            <Button
              aria-label={t("approveNamed", { title })}
              aria-disabled={!ready || pending}
              aria-busy={pending}
              onClick={() => {
                if (!ready || pending) return;
                setNotice("");
                run(
                  async () => {
                    const result = await confirmStory({
                      id: story.id,
                      revision: story.revision,
                      acknowledged: confirmed,
                    });
                    // A refusal can mean the profile or the story moved on: show what is true now.
                    if (!result.ok) router.refresh();
                    return result;
                  },
                  () => {
                    // The button goes away once approved, so focus moves to one that stays.
                    editButton.current?.focus();
                    setNotice(t("approvedNotice"));
                  },
                );
              }}
            >
              <Check aria-hidden />
              {t("approve")}
            </Button>
          )}
          <Button
            ref={editButton}
            variant="outline"
            aria-label={t("editNamed", { title })}
            onClick={() => {
              setError(null);
              setNotice("");
              setEditing(true);
            }}
          >
            <Pencil aria-hidden />
            {t("edit")}
          </Button>
          <Button
            variant="ghost"
            className="text-destructive hover:bg-danger-soft"
            aria-label={t("deleteNamed", { title })}
            onClick={() => {
              setError(null);
              setDeleting(true);
            }}
          >
            <Trash2 aria-hidden />
            {t("delete")}
          </Button>
        </div>
      </article>

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { title })}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          {error ? (
            <p role="alert" className="text-destructive text-[13px] font-medium">
              {error}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("form.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive-solid"
              disabled={pending}
              onClick={() => {
                run(
                  () => removeStory({ id: story.id }),
                  () => {
                    setDeleting(false);
                    // The card goes away, so focus moves to something that stays.
                    document.getElementById("main")?.focus();
                  },
                );
              }}
            >
              <Trash2 aria-hidden />
              {t("deleteYes")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
