"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRunner } from "@/features/profile/ui/use-runner";
import { saveSearchPrefs } from "../actions";
import { PrefsInput, type PrefsValues } from "../schema";

const split = (value: string) => value.split(",");

export function PrefsForm({ prefs }: { prefs: PrefsValues }) {
  const t = useTranslations("settings.prefs");
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const { run, pending, error, setError } = useRunner();
  const [saved, setSaved] = useState(false);
  const [titles, setTitles] = useState(prefs.targetTitles);
  const [title, setTitle] = useState("");
  const [locations, setLocations] = useState(prefs.locations.join(", "));
  const [remoteOk, setRemoteOk] = useState(prefs.remoteOk);
  const [salary, setSalary] = useState(prefs.minSalary === null ? "" : String(prefs.minSalary));
  const [currency, setCurrency] = useState(prefs.minSalaryCurrency ?? "");
  const [exclude, setExclude] = useState(prefs.excludeKeywords.join(", "));

  const withTyped = () => {
    const next = title.trim();
    if (!next || titles.some((v) => v.toLowerCase() === next.toLowerCase())) return titles;
    return [...titles, next];
  };
  const add = () => {
    setTitles(withTyped());
    setTitle("");
    setSaved(false);
  };

  const submit = () => {
    setSaved(false);
    // A title typed but not added is still meant.
    const values = {
      targetTitles: withTyped(),
      locations: split(locations),
      remoteOk,
      minSalary: salary.trim() === "" ? null : Number(salary.trim()),
      minSalaryCurrency: currency.trim() === "" ? null : currency.trim(),
      excludeKeywords: split(exclude),
    };
    const parsed = PrefsInput.safeParse(values);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? null);
      return;
    }
    setError(null);
    run(
      () => saveSearchPrefs(values),
      () => {
        setTitles(parsed.data.targetTitles);
        setTitle("");
        // Show what was stored, not what was typed.
        setLocations(parsed.data.locations.join(", "));
        setCurrency(parsed.data.minSalaryCurrency ?? "");
        setExclude(parsed.data.excludeKeywords.join(", "));
        setSaved(true);
      },
    );
  };

  return (
    <form
      noValidate
      aria-label={t("title")}
      className="flex max-w-xl flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onChange={() => {
        setSaved(false);
      }}
    >
      <p className="text-muted-foreground">{t("lead")}</p>

      <div className="flex flex-col gap-2">
        {titles.length > 0 ? (
          <ul aria-label={t("titles")} className="flex flex-wrap gap-1.5">
            {titles.map((name) => (
              <li
                key={name}
                className="bg-muted flex items-center gap-1 rounded-full py-1 pr-1 pl-3 text-[13px]"
              >
                {name}
                <Button
                  size="sm"
                  variant="ghost"
                  className="size-7 rounded-full p-0"
                  aria-label={t("removeTitle", { name })}
                  onClick={() => {
                    setTitles(titles.filter((v) => v !== name));
                    setSaved(false);
                  }}
                >
                  <X aria-hidden className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <FormField id={id("title")} label={t("addTitle")}>
          <div className="flex max-w-sm gap-2">
            <Input
              id={id("title")}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
            />
            <Button variant="outline" onClick={add}>
              {t("add")}
            </Button>
          </div>
        </FormField>
      </div>

      <FormField id={id("locations")} label={t("locations")} hint={t("commas")}>
        <Input
          id={id("locations")}
          aria-describedby={`${id("locations")}-message`}
          value={locations}
          onChange={(e) => {
            setLocations(e.target.value);
          }}
        />
      </FormField>

      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="accent-primary size-5"
          checked={remoteOk}
          onChange={(e) => {
            setRemoteOk(e.target.checked);
          }}
        />
        {t("remoteOk")}
      </label>

      <div className="grid max-w-sm grid-cols-[1fr_7rem] gap-3">
        <FormField id={id("salary")} label={t("salary")}>
          <Input
            id={id("salary")}
            inputMode="numeric"
            value={salary}
            onChange={(e) => {
              setSalary(e.target.value);
            }}
          />
        </FormField>
        <FormField id={id("currency")} label={t("currency")}>
          <Input
            id={id("currency")}
            maxLength={3}
            autoCapitalize="characters"
            value={currency}
            onChange={(e) => {
              setCurrency(e.target.value);
            }}
          />
        </FormField>
      </div>

      <FormField id={id("exclude")} label={t("exclude")} hint={t("commas")}>
        <Input
          id={id("exclude")}
          aria-describedby={`${id("exclude")}-message`}
          value={exclude}
          onChange={(e) => {
            setExclude(e.target.value);
          }}
        />
      </FormField>

      {error ? (
        <p
          role="alert"
          className="bg-danger-soft text-destructive rounded-lg px-3 py-2.5 text-[13px]"
        >
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
        <p role="status" className="text-success text-[13px] font-medium">
          {saved ? t("saved") : ""}
        </p>
      </div>
    </form>
  );
}
