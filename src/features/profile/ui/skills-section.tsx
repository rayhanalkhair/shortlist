"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
      <h2
        id={`${uid}-title`}
        className="flex items-center gap-2.5 text-xl font-semibold tracking-tight"
      >
        <span aria-hidden className="bg-ai size-2.5 rounded-full" />
        {t("title")}
      </h2>
      {skills.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {skills.map((skill) => (
            <li
              key={skill.id}
              className="bg-background ring-border flex items-center gap-1 rounded-full py-0.5 pr-1 pl-3.5 text-sm shadow-[inset_0_0_0_1px_var(--border)] ring-1"
            >
              {skill.name}
              <Button
                size="icon-sm"
                variant="ghost"
                className="rounded-full"
                aria-label={t("remove", { name: skill.name })}
                disabled={pending}
                onClick={() => {
                  run(() => deleteSkill({ id: skill.id }));
                }}
              >
                <X aria-hidden className="size-3.5" />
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
        className="flex max-w-md items-end gap-2"
      >
        <div className="flex-1">
          <FormField id={`${uid}-add`} label={t("add")}>
            <Input
              id={`${uid}-add`}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          </FormField>
        </div>
        <Button type="submit" variant="outline" disabled={pending || text.trim() === ""}>
          <Plus aria-hidden />
          {t("addButton")}
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : null}
    </section>
  );
}
