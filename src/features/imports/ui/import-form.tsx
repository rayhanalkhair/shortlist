"use client";

import {
  AlignLeft,
  ArrowRight,
  CircleAlert,
  FileText,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatResetWib } from "@/features/quota/format";
import { PDF_MAX_BYTES } from "@/lib/pdf/limits";
import { parseImport } from "../actions";
import { cn } from "@/lib/utils";

type Tab = "pdf" | "text";

/** Upload or paste, then read. The input is kept when something fails. */
export function ImportForm() {
  const t = useTranslations("import");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const uid = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<Tab>("pdf");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const clearFile = () => {
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
  };

  const submit = () => {
    setError(null);
    const form = new FormData();
    if (tab === "pdf") {
      if (!file) {
        setError({ message: t("nothing"), blocked: false });
        return;
      }
      // Checked here too: a bigger upload would be refused by the framework with no useful message.
      if (file.size > PDF_MAX_BYTES) {
        setError({ message: t("tooBig"), blocked: false });
        return;
      }
      form.set("file", file);
    } else {
      if (text.trim() === "") {
        setError({ message: t("nothing"), blocked: false });
        return;
      }
      form.set("text", text);
    }
    startTransition(async () => {
      try {
        const result = await parseImport(form);
        if (result.ok) {
          router.refresh();
          return;
        }
        const { code, message, resetsAt } = result.error;
        if (code === "unauthorized") {
          router.replace("/sign-in");
          return;
        }
        setError({
          message: resetsAt ? t("blocked", { message, time: formatResetWib(resetsAt) }) : message,
          blocked: code === "limit",
        });
      } catch {
        setError({ message: tErr("generic"), blocked: false });
      }
    });
  };

  const segment = (value: Tab, label: string, Icon: typeof Upload) => (
    <button
      type="button"
      aria-pressed={tab === value}
      onClick={() => {
        setTab(value);
        setError(null);
      }}
      className={cn(
        "text-muted-foreground flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium max-sm:h-10",
        tab === value && "bg-background text-foreground shadow-sm",
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {label}
    </button>
  );

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="ring-border flex flex-col gap-4 rounded-2xl p-4 shadow-lg ring-1"
    >
      <div className="bg-secondary inline-flex self-start rounded-full p-1">
        {segment("pdf", t("tabPdf"), FileText)}
        {segment("text", t("tabText"), AlignLeft)}
      </div>

      {tab === "pdf" ? (
        <div className="flex flex-col gap-2">
          <label
            htmlFor={`${uid}-file`}
            className="border-primary bg-teal-soft/40 has-focus-visible:ring-ring flex min-h-26 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed p-5 text-center has-focus-visible:ring-2"
          >
            <Upload aria-hidden className="text-primary size-5" />
            <span className="font-medium">{file ? file.name : t("dropTitle")}</span>
            <input
              ref={fileInput}
              id={`${uid}-file`}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              aria-describedby={`${uid}-file-hint`}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError(null);
              }}
            />
          </label>
          <div className="flex items-center justify-between gap-3">
            <p id={`${uid}-file-hint`} className="text-muted-foreground text-xs">
              {t("dropHint")}
            </p>
            {file ? (
              <Button variant="outline" size="sm" onClick={clearFile}>
                <X aria-hidden />
                {t("remove")}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-text`} className="text-[13px] font-medium">
            {t("textLabel")}
          </label>
          <Textarea
            id={`${uid}-text`}
            value={text}
            placeholder={t("textPlaceholder")}
            className="min-h-36"
            aria-describedby={`${uid}-text-hint`}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
          />
          <p id={`${uid}-text-hint`} className="text-muted-foreground text-xs">
            {t("textHint")}
          </p>
        </div>
      )}

      {error ? (
        <p
          role="alert"
          className={cn(
            "flex gap-2 rounded-lg px-3 py-2.5 text-[13px]",
            error.blocked ? "bg-warning-soft text-warning" : "bg-danger-soft text-destructive",
          )}
        >
          {error.blocked ? (
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          ) : (
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          )}
          <span>{error.message}</span>
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-4">
        <p role="status" className="text-muted-foreground text-xs">
          {pending ? t("readingNote") : t("quota")}
        </p>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? t("reading") : t("submit")}
          {pending ? null : <ArrowRight aria-hidden />}
        </Button>
      </div>
    </form>
  );
}
