"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { removeItem, reorderItem } from "../actions";
import { ItemForm } from "./item-form";
import { useRunner } from "./use-runner";
import type { ItemView } from "./view";

/** Each kind of entry keeps its colour everywhere: section dot, bullets, filters. */
const KIND_DOT: Record<ItemView["kind"], string> = {
  experience: "bg-primary",
  education: "bg-warning",
  project: "bg-ai",
  certification: "bg-rose",
};
const KIND_TEXT: Record<ItemView["kind"], string> = {
  experience: "text-primary",
  education: "text-warning",
  project: "text-ai",
  certification: "text-rose",
};

function ItemRow({
  item,
  position,
  total,
  onMoved,
  onDeleted,
}: {
  item: ItemView;
  position: number;
  total: number;
  onMoved: (message: string) => void;
  onDeleted: () => void;
}) {
  const t = useTranslations("profile.item");
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { run, pending, error, setError } = useRunner();
  const editButton = useRef<HTMLButtonElement>(null);
  const moved = useRef<HTMLElement | null>(null);
  const wasEditing = useRef(false);

  // The edit form replaces the row, so give focus back to the button that opened it.
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  // Reordering moves this row in the DOM, which can drop focus.
  useEffect(() => {
    if (moved.current && document.activeElement === document.body) moved.current.focus();
  }, [position]);

  if (editing) {
    return (
      <li id={`item-${item.id}`} className="border-t py-5">
        <ItemForm
          kind={item.kind}
          item={item}
          onDone={() => {
            setEditing(false);
          }}
        />
      </li>
    );
  }

  const dates =
    item.startDate || item.endDate || item.isCurrent
      ? `${item.startDate ?? ""} – ${item.isCurrent ? t("present") : (item.endDate ?? "")}`
      : null;
  const subtitle = [item.org, item.location].filter(Boolean).join(" · ");

  const move = (direction: "up" | "down") => {
    moved.current = document.activeElement as HTMLElement | null;
    run(
      () => reorderItem({ id: item.id, direction }),
      () => {
        const next = direction === "up" ? position - 1 : position + 1;
        onMoved(t("moved", { title: item.title, position: next, total }));
      },
    );
  };

  return (
    <li id={`item-${item.id}`} className="border-t py-5">
      <article className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-base font-semibold tracking-tight">{item.title}</h3>
          {subtitle ? <p className="text-muted-foreground">{subtitle}</p> : null}
          {dates ? <p className="tabular text-muted-foreground">{dates}</p> : null}
          {item.bullets.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-1.5">
              {item.bullets.map((b) => (
                <li key={b.id} className="flex gap-2">
                  <span aria-hidden className={KIND_TEXT[item.kind]}>
                    •
                  </span>
                  <span>{b.text}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {item.tags.length > 0 ? (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {item.tags.map((tag) => (
                <li
                  key={tag}
                  className="bg-muted text-muted-foreground rounded-full px-2.5 py-0.5 text-xs"
                >
                  {tag}
                </li>
              ))}
            </ul>
          ) : null}
          {error && !confirming ? (
            <p role="alert" className="text-destructive mt-2 text-[13px] font-medium">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 gap-0.5">
          <Button
            ref={editButton}
            variant="ghost"
            size="sm"
            aria-label={t("edit", { title: item.title })}
            onClick={() => {
              setEditing(true);
            }}
          >
            <Pencil aria-hidden />
            {t("editShort")}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("moveUp", { title: item.title })}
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
            aria-label={t("moveDown", { title: item.title })}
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
            className="text-destructive hover:bg-danger-soft"
            aria-label={t("delete", { title: item.title })}
            disabled={pending}
            onClick={() => {
              setError(null);
              setConfirming(true);
            }}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </article>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmTitle", { title: item.title })}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          {error ? (
            <p role="alert" className="text-destructive text-[13px] font-medium">
              {error}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive-solid"
              disabled={pending}
              onClick={() => {
                run(
                  () => removeItem({ id: item.id }),
                  () => {
                    setConfirming(false);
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

/** One kind of entry (experience, projects, ...): its rows in order and an add form. */
export function ItemSection({ kind, items }: { kind: ItemView["kind"]; items: ItemView[] }) {
  const tKinds = useTranslations("profile.kinds");
  const tAdd = useTranslations("profile.add");
  const t = useTranslations("profile.item");
  const [adding, setAdding] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const headingId = `section-${kind}`;
  const addButton = useRef<HTMLButtonElement>(null);
  const [refocusAdd, setRefocusAdd] = useState(0);
  const wasAdding = useRef(false);

  useEffect(() => {
    if (wasAdding.current && !adding) addButton.current?.focus();
    wasAdding.current = adding;
  }, [adding]);

  // After a delete the row and its dialog are gone; wait out the dialog's own focus return.
  useEffect(() => {
    if (refocusAdd === 0) return;
    const timer = setTimeout(() => addButton.current?.focus(), 50);
    return () => {
      clearTimeout(timer);
    };
  }, [refocusAdd, items.length]);

  return (
    <section aria-labelledby={`${headingId}-title`} id={headingId} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3 pb-1">
        <h2
          id={`${headingId}-title`}
          className="flex items-center gap-2.5 text-xl font-semibold tracking-tight"
        >
          <span aria-hidden className={cn("size-2.5 rounded-full", KIND_DOT[kind])} />
          {tKinds(kind)}
        </h2>
        {adding ? null : (
          <Button
            ref={addButton}
            variant="outline"
            size="sm"
            onClick={() => {
              setAdding(true);
            }}
          >
            <Plus aria-hidden />
            {tAdd(kind)}
          </Button>
        )}
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {items.length === 0 && !adding ? (
        <p className="text-muted-foreground border-t py-4">{t("none")}</p>
      ) : null}
      <ul>
        {items.map((item, index) => (
          <ItemRow
            key={item.id}
            item={item}
            position={index + 1}
            total={items.length}
            onMoved={setAnnouncement}
            onDeleted={() => {
              setRefocusAdd((n) => n + 1);
            }}
          />
        ))}
      </ul>
      {adding ? (
        <div className="border-t pt-5">
          <ItemForm
            kind={kind}
            onDone={() => {
              setAdding(false);
            }}
          />
        </div>
      ) : null}
    </section>
  );
}
