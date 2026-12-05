"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import type { EditControls } from "@/components/draft-view";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRunner } from "@/features/profile/ui/use-runner";
import { saveCoverLetter } from "../actions";
import type { CoverLetterDoc } from "../schema";

/** Reword or remove paragraphs. Their sources stay with them and are not editable (D5). */
export function LetterEditForm({
  id,
  doc,
  revision,
  saved,
  cancel,
}: { id: string; doc: CoverLetterDoc; revision: string } & EditControls) {
  // The content this form was opened on, even if the page refreshes underneath it.
  const [seen] = useState(revision);
  const t = useTranslations("coverLetters.form");
  const uid = useId();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  const { run, pending, error } = useRunner();
  const [greeting, setGreeting] = useState(doc.greeting);
  const [closing, setClosing] = useState(doc.closing);
  const [paragraphs, setParagraphs] = useState(() =>
    doc.paragraphs.map((p, index) => ({ index, text: p.text })),
  );

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        run(
          () => saveCoverLetter({ id, revision: seen, edit: { greeting, paragraphs, closing } }),
          saved,
        );
      }}
    >
      <p className="text-muted-foreground text-[13px]">{t("note")}</p>
      <FormField id={`${uid}-greeting`} label={t("greeting")}>
        <Input
          id={`${uid}-greeting`}
          ref={first}
          value={greeting}
          onChange={(e) => {
            setGreeting(e.target.value);
          }}
        />
      </FormField>

      {paragraphs.map((paragraph, i) => {
        const field = `${uid}-p${String(paragraph.index)}`;
        return (
          <div key={paragraph.index} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <FormField id={field} label={t("paragraph", { n: i + 1 })}>
                <Textarea
                  id={field}
                  value={paragraph.text}
                  onChange={(e) => {
                    const text = e.target.value;
                    setParagraphs((all) =>
                      all.map((p) => (p.index === paragraph.index ? { ...p, text } : p)),
                    );
                  }}
                />
              </FormField>
            </div>
            <Button
              type="button"
              size="icon"
              variant="destructive"
              aria-label={t("remove", { n: i + 1 })}
              onClick={() => {
                // The button goes away with its paragraph, so focus moves somewhere that stays.
                first.current?.focus();
                setParagraphs((all) => all.filter((p) => p.index !== paragraph.index));
              }}
            >
              <X aria-hidden />
            </Button>
          </div>
        );
      })}

      <FormField id={`${uid}-closing`} label={t("closing")}>
        <Input
          id={`${uid}-closing`}
          value={closing}
          onChange={(e) => {
            setClosing(e.target.value);
          }}
        />
      </FormField>

      {error ? (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" aria-disabled={pending} aria-busy={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
        <Button type="button" variant="outline" onClick={cancel}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}
