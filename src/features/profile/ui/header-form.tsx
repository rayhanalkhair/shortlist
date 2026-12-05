"use client";

import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveProfile } from "../actions";
import { ProfileInputSchema } from "../schema";
import { useRunner } from "./use-runner";
import type { ProfileView } from "./view";

interface FormValues {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  summary: string;
  links: { label: string; url: string }[];
}

const FIELDS = ["fullName", "headline", "email", "phone", "location", "summary"] as const;

export function HeaderForm({ profile, onDone }: { profile: ProfileView; onDone: () => void }) {
  const t = useTranslations("profile.details");
  const uid = useId();
  const { run, pending, error, setError } = useRunner();
  const [saved, setSaved] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setError: setFieldError,
    formState: { errors },
  } = useForm<FormValues>({
    defaultValues: {
      fullName: profile.fullName,
      headline: profile.headline ?? "",
      email: profile.email ?? "",
      phone: profile.phone ?? "",
      location: profile.location ?? "",
      summary: profile.summary ?? "",
      links: profile.links,
    },
  });
  const links = useFieldArray({ control, name: "links", keyName: "key" });

  const submit = handleSubmit((values) => {
    setError(null);
    setSaved(false);
    const parsed = ProfileInputSchema.safeParse(values);
    if (!parsed.success) {
      let general: string | null = null;
      for (const issue of parsed.error.issues) {
        const head = String(issue.path[0] ?? "");
        if (head === "links" && typeof issue.path[1] === "number") {
          const sub = issue.path[2] === "url" ? "url" : "label";
          setFieldError(`links.${String(issue.path[1])}.${sub}` as `links.${number}.url`, {
            message: issue.message,
          });
        } else if ((FIELDS as readonly string[]).includes(head)) {
          setFieldError(head as (typeof FIELDS)[number], { message: issue.message });
        } else general ??= issue.message;
      }
      if (general) setError(general);
      return;
    }
    run(
      () => saveProfile(values),
      () => {
        setSaved(true);
      },
    );
  });

  const id = (name: string) => `${uid}-${name}`;
  const describe = (name: (typeof FIELDS)[number]) => ({
    "aria-invalid": errors[name] ? (true as const) : undefined,
    "aria-describedby": errors[name] ? `${id(name)}-message` : undefined,
  });

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      noValidate
      aria-label={t("title")}
      className="bg-muted flex flex-col gap-4 rounded-xl p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={id("fullName")} label={t("fullName")} error={errors.fullName?.message}>
          <Input
            id={id("fullName")}
            autoComplete="name"
            {...describe("fullName")}
            {...register("fullName")}
          />
        </FormField>
        <FormField id={id("headline")} label={t("headline")} error={errors.headline?.message}>
          <Input id={id("headline")} {...describe("headline")} {...register("headline")} />
        </FormField>
        <FormField id={id("email")} label={t("email")} error={errors.email?.message}>
          <Input
            id={id("email")}
            type="email"
            autoComplete="email"
            {...describe("email")}
            {...register("email")}
          />
        </FormField>
        <FormField id={id("phone")} label={t("phone")} error={errors.phone?.message}>
          <Input
            id={id("phone")}
            type="tel"
            autoComplete="tel"
            {...describe("phone")}
            {...register("phone")}
          />
        </FormField>
        <FormField id={id("location")} label={t("location")} error={errors.location?.message}>
          <Input id={id("location")} {...describe("location")} {...register("location")} />
        </FormField>
      </div>
      <FormField id={id("summary")} label={t("summary")} error={errors.summary?.message}>
        <Textarea id={id("summary")} {...describe("summary")} {...register("summary")} />
      </FormField>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">{t("links")}</legend>
        <ul className="flex flex-col gap-3">
          {links.fields.map((field, index) => {
            const n = index + 1;
            const labelError = errors.links?.[index]?.label?.message;
            const urlError = errors.links?.[index]?.url?.message;
            return (
              <li key={field.key} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                <FormField
                  id={id(`link-label-${String(index)}`)}
                  label={`${t("linkLabel")} ${String(n)}`}
                  error={labelError}
                >
                  <Input
                    id={id(`link-label-${String(index)}`)}
                    aria-invalid={labelError ? true : undefined}
                    aria-describedby={
                      labelError ? `${id(`link-label-${String(index)}`)}-message` : undefined
                    }
                    {...register(`links.${String(index)}.label` as `links.${number}.label`)}
                  />
                </FormField>
                <FormField
                  id={id(`link-url-${String(index)}`)}
                  label={`${t("linkUrl")} ${String(n)}`}
                  error={urlError}
                >
                  <Input
                    id={id(`link-url-${String(index)}`)}
                    type="url"
                    aria-invalid={urlError ? true : undefined}
                    aria-describedby={
                      urlError ? `${id(`link-url-${String(index)}`)}-message` : undefined
                    }
                    {...register(`links.${String(index)}.url` as `links.${number}.url`)}
                  />
                </FormField>
                <Button
                  variant="destructive"
                  aria-label={t("removeLink", { n })}
                  onClick={() => {
                    links.remove(index);
                  }}
                >
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </li>
            );
          })}
        </ul>
        <div>
          <Button
            size="sm"
            onClick={() => {
              links.append({ label: "", url: "" });
            }}
          >
            <Plus aria-hidden className="size-4" />
            {t("addLink")}
          </Button>
        </div>
      </fieldset>

      {error ? (
        <p
          role="alert"
          className="bg-danger-soft text-destructive rounded-lg px-3 py-2.5 text-[13px]"
        >
          {error}
        </p>
      ) : null}
      <p role="status" className="text-success text-[13px] font-medium">
        {saved ? t("saved") : ""}
      </p>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
        <Button variant="outline" onClick={onDone}>
          {t("close")}
        </Button>
      </div>
    </form>
  );
}
