"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveLeadAsJob } from "@/features/intake/actions";
import { addJob } from "../actions";

/**
 * Link, text or both. Whatever was typed stays when something fails. With a lead, only the text is
 * asked for: the lead already has the address, and it is never fetched (D9).
 */
export function PasteForm({ leadId }: { leadId?: string }) {
  const t = useTranslations("jobs.new");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const uid = useId();
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = leadId ? await saveLeadAsJob({ leadId, text }) : await addJob({ url, text });
        if (result.ok) {
          router.push(`/jobs/${result.data.jobId}${result.data.existing ? "?existing=1" : ""}`);
          router.refresh();
          return;
        }
        if (result.error.code === "unauthorized") {
          router.replace("/sign-in");
          return;
        }
        setError({ message: result.error.message, blocked: result.error.code === "limit" });
      } catch {
        setError({ message: tErr("generic"), blocked: false });
      }
    });
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="ring-border flex flex-col gap-4 rounded-2xl p-4 shadow-lg ring-1"
    >
      <div className={leadId ? "hidden" : "flex flex-col gap-1.5"}>
        <label htmlFor={`${uid}-url`} className="text-[13px] font-medium">
          {t("url")}
        </label>
        <Input
          id={`${uid}-url`}
          type="url"
          value={url}
          placeholder="https://"
          onChange={(event) => {
            setUrl(event.target.value);
            setError(null);
          }}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${uid}-text`} className="text-[13px] font-medium">
          {t("text")}
        </label>
        <Textarea
          id={`${uid}-text`}
          value={text}
          placeholder={t("placeholder")}
          className="min-h-48"
          aria-describedby={`${uid}-hint`}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
        />
        <p id={`${uid}-hint`} className="text-muted-foreground text-xs">
          {leadId ? t("leadHint") : t("hint")}
        </p>
      </div>
      {error ? <ActionError {...error} /> : null}
      <div className="flex items-center justify-between gap-4">
        <p role="status" className="text-muted-foreground text-xs">
          {pending ? t("readingNote") : t("quota")}
        </p>
        <Button type="submit" aria-disabled={pending} aria-busy={pending}>
          {pending ? t("reading") : leadId ? t("leadSubmit") : t("submit")}
        </Button>
      </div>
    </form>
  );
}
