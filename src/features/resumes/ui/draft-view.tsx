"use client";

import { Check, Download, Lock, Pencil, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { useRunner } from "@/features/profile/ui/use-runner";
import { freezeResume } from "../actions";
import type { ResumeDoc } from "../schema";
import { EditForm } from "./edit-form";

/** A draft: the preview beside its checks, or the edit form. */
export function DraftView({
  id,
  doc,
  errors,
  warnings,
  children,
}: {
  id: string;
  doc: ResumeDoc;
  errors: string[];
  warnings: string[];
  /** The preview, rendered on the server. */
  children: ReactNode;
}) {
  const t = useTranslations("resumes");
  const { run, pending, error } = useRunner();
  const [editing, setEditing] = useState(false);
  const [confirmed, setConfirmed] = useState<string[]>([]);

  if (editing) {
    return (
      <EditForm
        id={id}
        doc={doc}
        done={() => {
          setEditing(false);
        }}
      />
    );
  }

  const ready = errors.length === 0 && warnings.every((w) => confirmed.includes(w));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="flex min-w-0 flex-col gap-2">
        {children}
        <p className="text-muted-foreground text-xs">{t("stored")}</p>
      </div>
      <aside className="flex flex-col gap-3">
        <section
          aria-labelledby="checks-title"
          className="bg-muted flex flex-col gap-2.5 rounded-xl p-3.5"
        >
          <h2 id="checks-title" className="text-[13px] font-semibold">
            {t("checks")}
          </h2>
          {errors.length > 0 ? (
            <div className="bg-danger-soft text-destructive rounded-lg px-3 py-2.5 text-[13px]">
              <p className="font-medium">{t("problems")}</p>
              <ul className="list-disc pl-4">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="bg-success-soft text-success flex gap-2 rounded-lg px-3 py-2.5 text-[13px]">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("clean")}
            </p>
          )}
          {warnings.map((term) => (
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
                    const on = e.target.checked;
                    setConfirmed((all) => (on ? [...all, term] : all.filter((w) => w !== term)));
                  }}
                />
                <span className="min-w-0 break-words">{t("confirm", { term })}</span>
              </label>
            </div>
          ))}
        </section>

        <Button
          aria-disabled={!ready || pending}
          aria-busy={pending}
          aria-describedby="freeze-hint"
          onClick={() => {
            if (!ready || pending) return;
            run(() => freezeResume({ id, acknowledged: confirmed }));
          }}
        >
          <Lock aria-hidden />
          {pending ? t("freezing") : t("freeze")}
        </Button>
        <p id="freeze-hint" className="text-muted-foreground text-xs">
          {ready || errors.length > 0 ? t("freezeHint") : t("confirmHint")}
        </p>
        {error ? (
          <p role="alert" className="text-destructive text-[13px] font-medium">
            {error}
          </p>
        ) : null}
        <Button
          variant="outline"
          onClick={() => {
            setEditing(true);
          }}
        >
          <Pencil aria-hidden />
          {t("edit")}
        </Button>
        <a
          href={`/api/resume-versions/${id}/pdf`}
          download
          className={buttonVariants({ variant: "outline" })}
        >
          <Download aria-hidden />
          {t("downloadDraft")}
        </a>
      </aside>
    </div>
  );
}
