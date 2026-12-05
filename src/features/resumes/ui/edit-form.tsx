"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRunner } from "@/features/profile/ui/use-runner";
import { saveResume } from "../actions";
import type { ResumeDoc } from "../schema";

/** Reword or remove. Sources, titles, employers and dates are not editable here (D5). */
export function EditForm({
  id,
  doc,
  revision,
  saved,
  cancel,
}: {
  id: string;
  doc: ResumeDoc;
  revision: string;
  saved: () => void;
  cancel: () => void;
}) {
  // The content this form was opened on, even if the page refreshes underneath it.
  const [seen] = useState(revision);
  const t = useTranslations("resumes.form");
  const uid = useId();
  const first = useRef<HTMLTextAreaElement>(null);
  // Opening the form replaces the preview, so move focus into it.
  useEffect(() => {
    first.current?.focus();
  }, []);
  const { run, pending, error } = useRunner();
  const [summary, setSummary] = useState(doc.summary);
  const [skills, setSkills] = useState(doc.skills.join(", "));
  const [items, setItems] = useState(() =>
    doc.sections.flatMap((section) =>
      section.items.map((item) => ({
        sourceItemId: item.sourceItemId,
        title: item.title,
        bullets: item.bullets.map((b, index) => ({ index, text: b.text })),
      })),
    ),
  );

  const save = () => {
    if (pending) return;
    run(
      () =>
        saveResume({
          id,
          revision: seen,
          edit: {
            summary,
            items: items.map(({ sourceItemId, bullets }) => ({ sourceItemId, bullets })),
            skills: skills
              .split(",")
              .map((s) => s.trim())
              .filter((s) => s !== ""),
          },
        }),
      saved,
    );
  };

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <p className="text-muted-foreground text-[13px]">{t("note")}</p>
      <FormField id={`${uid}-summary`} label={t("summary")}>
        <Textarea
          id={`${uid}-summary`}
          value={summary}
          ref={first}
          onChange={(e) => {
            setSummary(e.target.value);
          }}
        />
      </FormField>

      {items.map((item, i) => (
        <fieldset
          key={item.sourceItemId}
          tabIndex={-1}
          className="flex flex-col gap-3 border-t pt-3"
        >
          <legend className="font-semibold">{item.title}</legend>
          {item.bullets.map((bullet, j) => {
            const field = `${uid}-${String(i)}-${String(bullet.index)}`;
            return (
              <div key={bullet.index} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <FormField id={field} label={t("bullet", { n: j + 1, title: item.title })}>
                    <Textarea
                      id={field}
                      value={bullet.text}
                      onChange={(e) => {
                        const text = e.target.value;
                        setItems((all) =>
                          all.map((x, k) =>
                            k === i
                              ? {
                                  ...x,
                                  bullets: x.bullets.map((b) =>
                                    b.index === bullet.index ? { ...b, text } : b,
                                  ),
                                }
                              : x,
                          ),
                        );
                      }}
                    />
                  </FormField>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="destructive"
                  aria-label={t("removeBullet", { n: j + 1, title: item.title })}
                  onClick={(e) => {
                    e.currentTarget.closest("fieldset")?.focus();
                    setItems((all) =>
                      all.map((x, k) =>
                        k === i
                          ? { ...x, bullets: x.bullets.filter((b) => b.index !== bullet.index) }
                          : x,
                      ),
                    );
                  }}
                >
                  <X aria-hidden />
                </Button>
              </div>
            );
          })}
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="self-start"
            onClick={() => {
              first.current?.focus();
              setItems((all) => all.filter((_, k) => k !== i));
            }}
          >
            {t("removeEntry", { title: item.title })}
          </Button>
        </fieldset>
      ))}

      <FormField id={`${uid}-skills`} label={t("skills")} hint={t("skillsHint")}>
        <Input
          id={`${uid}-skills`}
          aria-describedby={`${uid}-skills-message`}
          value={skills}
          onChange={(e) => {
            setSkills(e.target.value);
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
