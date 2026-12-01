"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { addItem, editItem } from "../actions";
import { ItemInputSchema } from "../schema";
import { useRunner } from "./use-runner";
import type { ItemView } from "./view";

interface FormValues {
  title: string;
  org: string;
  location: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  /** `id` is kept on existing bullets so the server can preserve their stable ids. */
  bullets: { id?: string; text: string }[];
  tagsText: string;
}

const emptyValues = (): FormValues => ({
  title: "",
  org: "",
  location: "",
  startDate: "",
  endDate: "",
  isCurrent: false,
  bullets: [],
  tagsText: "",
});

function valuesOf(item: ItemView): FormValues {
  return {
    title: item.title,
    org: item.org ?? "",
    location: item.location ?? "",
    startDate: item.startDate ?? "",
    endDate: item.endDate ?? "",
    isCurrent: item.isCurrent,
    bullets: item.bullets.map((b) => ({ id: b.id, text: b.text })),
    tagsText: item.tags.join(", "),
  };
}

const FIELD_PATHS = ["title", "org", "location", "startDate", "endDate"] as const;

/** Add (no `item`) or edit (with `item`) one entry. Bullets can be added, edited, moved and removed. */
export function ItemForm({
  kind,
  item,
  onDone,
}: {
  kind: ItemView["kind"];
  item?: ItemView;
  onDone: () => void;
}) {
  const t = useTranslations("profile.item");
  const uid = useId();
  const { run, pending, error, setError } = useRunner();
  const {
    register,
    control,
    handleSubmit,
    setError: setFieldError,
    formState: { errors },
  } = useForm<FormValues>({ defaultValues: item ? valuesOf(item) : emptyValues() });
  const bullets = useFieldArray({ control, name: "bullets", keyName: "key" });
  const isCurrent = useWatch({ control, name: "isCurrent" });

  const submit = handleSubmit((values) => {
    setError(null);
    const payload = {
      kind,
      title: values.title,
      org: values.org,
      location: values.location,
      startDate: values.startDate,
      endDate: values.isCurrent ? "" : values.endDate,
      isCurrent: values.isCurrent,
      bullets: values.bullets
        .filter((b) => b.text.trim() !== "")
        .map((b) => (b.id ? { id: b.id, text: b.text } : { text: b.text })),
      tags: values.tagsText
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s !== ""),
    };
    // Check on the client first so each message lands next to its field.
    const parsed = ItemInputSchema.safeParse(payload);
    if (!parsed.success) {
      let general: string | null = null;
      for (const issue of parsed.error.issues) {
        const head = String(issue.path[0] ?? "");
        const name =
          head === "bullets" && typeof issue.path[1] === "number"
            ? (`bullets.${String(issue.path[1])}.text` as `bullets.${number}.text`)
            : (FIELD_PATHS as readonly string[]).includes(head)
              ? (head as (typeof FIELD_PATHS)[number])
              : null;
        if (name) setFieldError(name, { message: issue.message });
        else general ??= issue.message;
      }
      if (general) setError(general);
      return;
    }
    run(() => (item ? editItem({ id: item.id, item: payload }) : addItem(payload)), onDone);
  });

  const id = (name: string) => `${uid}-${name}`;
  const describe = (name: keyof FormValues) => ({
    "aria-invalid": errors[name] ? (true as const) : undefined,
    "aria-describedby": errors[name] ? `${id(name)}-message` : undefined,
  });

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      noValidate
      aria-label={item ? t("edit", { title: item.title }) : undefined}
      className="rounded-card border-line bg-surface flex flex-col gap-4 border p-4"
    >
      <Field id={id("title")} label={t("title")} error={errors.title?.message}>
        <Input id={id("title")} {...describe("title")} {...register("title")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={id("org")} label={t("org")} error={errors.org?.message}>
          <Input id={id("org")} {...describe("org")} {...register("org")} />
        </Field>
        <Field id={id("location")} label={t("location")} error={errors.location?.message}>
          <Input id={id("location")} {...describe("location")} {...register("location")} />
        </Field>
        <Field id={id("startDate")} label={t("start")} error={errors.startDate?.message}>
          <Input
            id={id("startDate")}
            placeholder="2021-03"
            inputMode="numeric"
            {...describe("startDate")}
            {...register("startDate")}
          />
        </Field>
        <Field id={id("endDate")} label={t("end")} error={errors.endDate?.message}>
          <Input
            id={id("endDate")}
            placeholder="2023-06"
            inputMode="numeric"
            disabled={isCurrent}
            {...describe("endDate")}
            {...register("endDate")}
          />
        </Field>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
        <input type="checkbox" className="size-4" {...register("isCurrent")} />
        {t("current")}
      </label>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">{t("bullets")}</legend>
        {bullets.fields.length === 0 ? (
          <p className="text-muted text-sm">{t("noBullets")}</p>
        ) : null}
        <ul className="flex flex-col gap-3">
          {bullets.fields.map((field, index) => {
            const n = index + 1;
            const bulletError = errors.bullets?.[index]?.text?.message;
            return (
              <li key={field.key} className="flex flex-col gap-2">
                <Field
                  id={id(`bullet-${String(index)}`)}
                  label={t("bullet", { n })}
                  error={bulletError}
                >
                  <Textarea
                    id={id(`bullet-${String(index)}`)}
                    aria-invalid={bulletError ? true : undefined}
                    aria-describedby={
                      bulletError ? `${id(`bullet-${String(index)}`)}-message` : undefined
                    }
                    {...register(`bullets.${String(index)}.text` as `bullets.${number}.text`)}
                  />
                </Field>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    aria-label={t("moveBulletUp", { n })}
                    disabled={index === 0}
                    onClick={() => {
                      bullets.move(index, index - 1);
                    }}
                  >
                    <ArrowUp aria-hidden className="size-4" />
                  </Button>
                  <Button
                    size="sm"
                    aria-label={t("moveBulletDown", { n })}
                    disabled={index === bullets.fields.length - 1}
                    onClick={() => {
                      bullets.move(index, index + 1);
                    }}
                  >
                    <ArrowDown aria-hidden className="size-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={t("removeBullet", { n })}
                    onClick={() => {
                      bullets.remove(index);
                    }}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        <div>
          <Button
            size="sm"
            onClick={() => {
              bullets.append({ text: "" });
            }}
          >
            <Plus aria-hidden className="size-4" />
            {t("addBullet")}
          </Button>
        </div>
      </fieldset>

      <Field id={id("tags")} label={t("tags")}>
        <Input id={id("tags")} {...register("tagsText")} />
      </Field>

      {error ? (
        <p
          role="alert"
          className="rounded-control border-danger bg-danger-soft text-danger border px-3 py-2 text-sm"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={pending} aria-busy={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
        <Button onClick={onDone} disabled={pending}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}
