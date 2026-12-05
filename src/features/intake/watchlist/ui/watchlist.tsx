"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Result } from "@/lib/result";
import { runNow } from "../../actions";
import { addWatchCompany, removeWatchCompany, setWatchActive } from "../actions";
import type { WatchCompany } from "../service";
import { ATS_NAMES } from "../token";

function useAction() {
  const router = useRouter();
  const tErr = useTranslations("profile.error");
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const run = <T,>(action: () => Promise<Result<T>>, done: (data: T) => void) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) done(result.data);
        else if (result.error.code === "unauthorized") router.replace("/sign-in");
        else setError({ message: result.error.message, blocked: result.error.code === "limit" });
        router.refresh();
      } catch {
        setError({ message: tErr("generic"), blocked: false });
      }
    });
  };
  const clear = () => {
    setError(null);
  };
  return { run, pending, error, clear };
}

export function RunNow() {
  const t = useTranslations("settings.watchlist");
  const { run, pending, error } = useAction();
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col items-start gap-2">
      {error ? <ActionError {...error} /> : null}
      <Button
        variant="outline"
        className="max-sm:h-11"
        aria-disabled={pending}
        aria-busy={pending}
        onClick={() => {
          setNote("");
          run(
            () => runNow({}),
            ({ added, ranked, skipped, failed }) => {
              const said = [t("ran", { added, ranked })];
              if (skipped > 0) said.push(t("skipped", { skipped }));
              if (failed.length > 0) said.push(t("failed", { names: failed.join(", ") }));
              setNote(said.join(" "));
            },
          );
        }}
      >
        {pending ? t("running") : t("runNow")}
      </Button>
      <p role="status" className="text-[13px]">
        {pending ? t("running") : note}
      </p>
    </div>
  );
}

export function Watchlist({ companies }: { companies: WatchCompany[] }) {
  const t = useTranslations("settings.watchlist");
  const uid = useId();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const { run, pending, error, clear } = useAction();

  return (
    <div className="flex flex-col gap-4">
      <form
        noValidate
        className="flex flex-col items-start gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setNote("");
          run(
            () => addWatchCompany({ url, name }),
            (added) => {
              setUrl("");
              setName("");
              setNote(t("added", { name: added.name }));
            },
          );
        }}
      >
        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor={`${uid}-url`} className="text-[13px] font-medium">
            {t("url")}
          </label>
          <Input
            id={`${uid}-url`}
            type="url"
            value={url}
            placeholder="https://jobs.lever.co/company"
            aria-describedby={`${uid}-hint`}
            onChange={(event) => {
              setUrl(event.target.value);
              clear();
            }}
          />
          <p id={`${uid}-hint`} className="text-muted-foreground text-xs">
            {t("urlHint")}
          </p>
        </div>
        <div className="flex w-full flex-col gap-1.5">
          <label htmlFor={`${uid}-name`} className="text-[13px] font-medium">
            {t("name")}
          </label>
          <Input
            id={`${uid}-name`}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </div>
        {error ? <ActionError {...error} /> : null}
        <Button type="submit" className="max-sm:h-11" aria-disabled={pending}>
          {t("add")}
        </Button>
        <p role="status" className="text-muted-foreground text-[13px]">
          {note}
        </p>
      </form>

      {companies.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        <ul className="flex flex-col">
          {companies.map((company) => (
            <li key={company.id} className="flex flex-wrap items-center gap-3 border-t py-3">
              <div className="min-w-48 flex-1">
                <p className="font-medium break-words">{company.name}</p>
                <p className="text-muted-foreground text-[13px] break-all">
                  {ATS_NAMES[company.ats]} · {company.boardToken}
                  {company.active ? "" : ` · ${t("paused")}`}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="max-sm:h-11"
                aria-label={t(company.active ? "pauseNamed" : "resumeNamed", {
                  name: company.name,
                })}
                onClick={() => {
                  setNote("");
                  run(
                    () => setWatchActive({ id: company.id, active: !company.active }),
                    ({ active }) => {
                      setNote(t(active ? "resumed" : "pausedDone", { name: company.name }));
                    },
                  );
                }}
              >
                {t(company.active ? "pause" : "resume")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="max-sm:h-11"
                aria-label={t("removeNamed", { name: company.name })}
                onClick={() => {
                  setNote("");
                  run(
                    () => removeWatchCompany({ id: company.id }),
                    () => {
                      setNote(t("removed", { name: company.name }));
                      // The row and its button are gone.
                      document.getElementById(`${uid}-url`)?.focus();
                    },
                  );
                }}
              >
                {t("remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
