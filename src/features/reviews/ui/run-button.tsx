"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { Button } from "@/components/ui/button";
import { critiqueResume } from "../actions";

/** Runs the critic. The last review stays on screen when a run fails. */
export function RunCriticButton({ versionId, again }: { versionId: string; again: boolean }) {
  const t = useTranslations("critic");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const run = () => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await critiqueResume({ versionId });
        if (result.ok) {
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
        {pending ? t("reading") : again ? t("again") : t("run")}
      </Button>
      <p role="status" className="sr-only">
        {pending ? t("reading") : ""}
      </p>
    </div>
  );
}
