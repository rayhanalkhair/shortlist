"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRunner } from "@/features/profile/ui/use-runner";
import type { Result } from "@/lib/result";
import { addStory, editStory } from "../actions";
import { ItemPicker, type ItemChoice } from "./item-picker";

export interface StoryValues {
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  tags: string[];
  itemIds: string[];
}

const PARTS = ["situation", "task", "action", "result"] as const;

const EMPTY: StoryValues = {
  title: "",
  situation: "",
  task: "",
  action: "",
  result: "",
  tags: [],
  itemIds: [],
};

/**
 * Write a new story, or edit one (with `existing`). `from` starts a new one prefilled and saves it
 * its own way. The server checks it before saving.
 */
export function StoryForm({
  items,
  existing,
  from,
  done,
  cancel,
}: {
  items: ItemChoice[];
  existing?: { id: string; revision: string; values: StoryValues };
  from?: {
    values: StoryValues;
    note: string;
    save: (story: StoryValues) => Promise<Result<unknown>>;
  };
  done: () => void;
  cancel: () => void;
}) {
  const t = useTranslations("stories.form");
  const uid = useId();
  // The content this form was opened on, even if the page refreshes underneath it.
  const [seen] = useState(existing);
  const [values, setValues] = useState(seen?.values ?? from?.values ?? EMPTY);
  const [tags, setTags] = useState(values.tags.join(", "));
  const { run, pending, error } = useRunner();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);

  const set = (patch: Partial<StoryValues>) => {
    setValues((v) => ({ ...v, ...patch }));
  };

  return (
    <form
      noValidate
      className="bg-muted flex flex-col gap-4 rounded-xl p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const story = {
          ...values,
          tags: tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        };
        run<unknown>(() => {
          if (seen) return editStory({ id: seen.id, revision: seen.revision, story });
          return from ? from.save(story) : addStory({ story });
        }, done);
      }}
    >
      <FormField id={`${uid}-title`} label={t("title")}>
        <Input
          id={`${uid}-title`}
          ref={first}
          value={values.title}
          onChange={(e) => {
            set({ title: e.target.value });
          }}
        />
      </FormField>
      {PARTS.map((part) => (
        <FormField key={part} id={`${uid}-${part}`} label={t(part)}>
          <Textarea
            id={`${uid}-${part}`}
            value={values[part]}
            onChange={(e) => {
              set({ [part]: e.target.value });
            }}
          />
        </FormField>
      ))}
      <FormField id={`${uid}-tags`} label={t("tags")}>
        <Input
          id={`${uid}-tags`}
          value={tags}
          onChange={(e) => {
            setTags(e.target.value);
          }}
        />
      </FormField>
      <ItemPicker
        items={items}
        chosen={values.itemIds}
        onChange={(itemIds) => {
          set({ itemIds });
        }}
      />
      <p className="text-muted-foreground text-xs">{from?.note ?? t("note")}</p>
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
