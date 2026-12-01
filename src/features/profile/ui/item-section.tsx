"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { removeItem, reorderItem } from "../actions";
import { ItemForm } from "./item-form";
import { useRunner } from "./use-runner";
import type { ItemView } from "./view";

function ItemCard({
  item,
  position,
  total,
  onMoved,
}: {
  item: ItemView;
  position: number;
  total: number;
  onMoved: (message: string) => void;
}) {
  const t = useTranslations("profile.item");
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { run, pending, error } = useRunner();

  if (editing) {
    return (
      <ItemForm
        kind={item.kind}
        item={item}
        onDone={() => {
          setEditing(false);
        }}
      />
    );
  }

  const dates =
    item.startDate || item.endDate || item.isCurrent
      ? `${item.startDate ?? ""} – ${item.isCurrent ? t("present") : (item.endDate ?? "")}`
      : null;
  const subtitle = [item.org, item.location].filter(Boolean).join(" · ");

  const move = (direction: "up" | "down") => {
    run(
      () => reorderItem({ id: item.id, direction }),
      () => {
        const next = direction === "up" ? position - 1 : position + 1;
        onMoved(t("moved", { title: item.title, position: next, total }));
      },
    );
  };

  return (
    <article className="rounded-card border-line bg-surface flex flex-col gap-3 border p-4">
      <header className="flex flex-col gap-0.5">
        <h3 className="text-base font-semibold">{item.title}</h3>
        {subtitle ? <p className="text-muted text-sm">{subtitle}</p> : null}
        {dates ? <p className="tabular text-muted text-sm">{dates}</p> : null}
      </header>

      {item.bullets.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {item.bullets.map((b) => (
            <li key={b.id}>{b.text}</li>
          ))}
        </ul>
      ) : null}

      {item.tags.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {item.tags.map((tag) => (
            <li
              key={tag}
              className="rounded-control border-line text-muted border px-2 py-0.5 text-xs"
            >
              {tag}
            </li>
          ))}
        </ul>
      ) : null}

      {error ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : null}

      {confirming ? (
        <div
          role="group"
          aria-label={t("delete", { title: item.title })}
          className="flex flex-col gap-2"
        >
          <p className="text-sm">{t("confirmDelete", { title: item.title })}</p>
          <div className="flex gap-2">
            <Button
              variant="danger"
              disabled={pending}
              onClick={() => {
                run(() => removeItem({ id: item.id }));
              }}
            >
              {t("confirmYes")}
            </Button>
            <Button
              disabled={pending}
              onClick={() => {
                setConfirming(false);
              }}
            >
              {t("cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            aria-label={t("edit", { title: item.title })}
            onClick={() => {
              setEditing(true);
            }}
          >
            <Pencil aria-hidden className="size-4" />
            {t("editShort")}
          </Button>
          <Button
            size="sm"
            aria-label={t("moveUp", { title: item.title })}
            disabled={pending || position === 1}
            onClick={() => {
              move("up");
            }}
          >
            <ArrowUp aria-hidden className="size-4" />
          </Button>
          <Button
            size="sm"
            aria-label={t("moveDown", { title: item.title })}
            disabled={pending || position === total}
            onClick={() => {
              move("down");
            }}
          >
            <ArrowDown aria-hidden className="size-4" />
          </Button>
          <Button
            size="sm"
            variant="danger"
            aria-label={t("delete", { title: item.title })}
            disabled={pending}
            onClick={() => {
              setConfirming(true);
            }}
          >
            <Trash2 aria-hidden className="size-4" />
          </Button>
        </div>
      )}
    </article>
  );
}

/** One kind of entry (experience, projects, ...): its cards in order and an add form. */
export function ItemSection({ kind, items }: { kind: ItemView["kind"]; items: ItemView[] }) {
  const tKinds = useTranslations("profile.kinds");
  const tAdd = useTranslations("profile.add");
  const t = useTranslations("profile.item");
  const [adding, setAdding] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const headingId = `section-${kind}`;

  return (
    <section aria-labelledby={`${headingId}-title`} id={headingId} className="flex flex-col gap-3">
      <h2 id={`${headingId}-title`} className="text-xl font-semibold">
        {tKinds(kind)}
      </h2>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {items.length === 0 && !adding ? <p className="text-muted text-sm">{t("none")}</p> : null}
      <div className="flex flex-col gap-3">
        {items.map((item, index) => (
          <ItemCard
            key={item.id}
            item={item}
            position={index + 1}
            total={items.length}
            onMoved={setAnnouncement}
          />
        ))}
      </div>
      {adding ? (
        <ItemForm
          kind={kind}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : (
        <div>
          <Button
            onClick={() => {
              setAdding(true);
            }}
          >
            <Plus aria-hidden className="size-4" />
            {tAdd(kind)}
          </Button>
        </div>
      )}
    </section>
  );
}
