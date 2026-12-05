"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { Button } from "@/components/ui/button";
import { writeQuestions } from "../actions";

/** A retry after a lost answer sends the same key, so it cannot make a second set. */
export function WriteQuestionsButton({ jobId, again }: { jobId: string; again: boolean }) {
  const t = useTranslations("questions");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const key = useRef<string | null>(null);
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const [written, setWritten] = useState(false);

  const run = () => {
    if (pending) return;
    setError(null);
    setWritten(false);
    key.current ??= crypto.randomUUID();
    const sent = key.current;
    startTransition(async () => {
      try {
        const result = await writeQuestions({ jobId, key: sent });
        if (result.ok) {
          key.current = null;
          setWritten(true);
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
    <div className="flex flex-col items-start gap-2.5">
      {error ? <ActionError {...error} /> : null}
      <Button
        variant={again ? "outline" : "default"}
        aria-disabled={pending}
        aria-busy={pending}
        onClick={run}
      >
        <Sparkles aria-hidden />
        {pending ? t("writing") : again ? t("again") : t("write")}
      </Button>
      <p className="text-muted-foreground text-xs">{t("uses")}</p>
      <p role="status" className="sr-only">
        {pending ? t("writing") : written ? t("written") : ""}
      </p>
    </div>
  );
}
