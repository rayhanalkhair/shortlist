"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { addProfileSkills, deleteSkill } from "../actions";
import { useRunner } from "./use-runner";

export interface SkillView {
  id: string;
  name: string;
  category: string | null;
}

export function SkillsSection({ skills }: { skills: SkillView[] }) {
  const t = useTranslations("profile.skills");
  const uid = useId();
  const [text, setText] = useState("");
  const { run, pending, error } = useRunner();

  const add = () => {
    const names = text
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "");
    if (names.length === 0) return;
    run(
      () => addProfileSkills({ skills: names.map((name) => ({ name })) }),
      () => {
        setText("");
      },
    );
  };

  return (
    <section aria-labelledby={`${uid}-title`} id="section-skills" className="flex flex-col gap-3">
      <h2 id={`${uid}-title`} className="text-xl font-semibold">
        {t("title")}
      </h2>
      {skills.length === 0 ? (
        <p className="text-muted text-sm">{t("empty")}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {skills.map((skill) => (
            <li
              key={skill.id}
              className="rounded-control border-line bg-surface flex items-center gap-1 border py-0.5 pr-0.5 pl-3 text-sm"
            >
              {skill.name}
              <Button
                size="sm"
                variant="ghost"
                className="min-h-9"
                aria-label={t("remove", { name: skill.name })}
                disabled={pending}
                onClick={() => {
                  run(() => deleteSkill({ id: skill.id }));
                }}
              >
                <X aria-hidden className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <Field id={`${uid}-add`} label={t("add")}>
            <Input
              id={`${uid}-add`}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          </Field>
        </div>
        <Button type="submit" disabled={pending || text.trim() === ""}>
          {t("addButton")}
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : null}
    </section>
  );
}
