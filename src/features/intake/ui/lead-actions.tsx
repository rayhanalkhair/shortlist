"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { Button } from "@/components/ui/button";
import type { Result } from "@/lib/result";
import { changeLeadStatus, rankLeads, readMail } from "../actions";

/** One server action from a button: pending state, the error it returned, then a fresh page. */
function useAction() {
  const router = useRouter();
  const tErr = useTranslations("profile.error");
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<Result<unknown>>, done?: () => void) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) done?.();
        else if (result.error.code === "unauthorized") router.replace("/sign-in");
        else setError({ message: result.error.message, blocked: result.error.code === "limit" });
        router.refresh();
      } catch {
        setError({ message: tErr("generic"), blocked: false });
      }
    });
  };
  return { run, pending, error };
}

export function RankButton({ count }: { count: number }) {
  const t = useTranslations("leads");
  const { run, pending, error } = useAction();
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col items-start gap-2">
      {error ? <ActionError {...error} /> : null}
      {count > 0 ? (
        <Button
          variant="outline"
          aria-disabled={pending}
          aria-busy={pending}
          onClick={() => {
            setNote("");
            run(
              () => rankLeads({}),
              () => {
                setNote(t("ranked"));
              },
            );
          }}
        >
          {pending ? t("ranking") : t("rank", { count })}
        </Button>
      ) : null}
      <p role="status" className="text-muted-foreground text-xs">
        {pending ? t("ranking") : note}
      </p>
    </div>
  );
}

export function LeadStatusButton({
  id,
  to,
  title,
}: {
  id: string;
  to: "new" | "dismissed";
  title: string;
}) {
  const t = useTranslations("leads");
  const { run, pending, error } = useAction();
  const key = to === "new" ? "restore" : "dismiss";
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="max-sm:h-11"
        aria-label={t(`${key}Named`, { title })}
        aria-disabled={pending}
        onClick={() => {
          run(() => changeLeadStatus({ id, status: to }));
        }}
      >
        {t(key)}
      </Button>
      {error ? <ActionError {...error} /> : null}
    </>
  );
}

export function ReadMailButton({ id, subject }: { id: string; subject: string }) {
  const t = useTranslations("leads.mail");
  const { run, pending, error } = useAction();
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant="outline"
        size="sm"
        className="max-sm:h-11"
        aria-label={t("readNamed", { subject })}
        aria-disabled={pending}
        aria-busy={pending}
        onClick={() => {
          run(() => readMail({ id }));
        }}
      >
        {pending ? t("reading") : t("read")}
      </Button>
      {error ? <ActionError {...error} /> : null}
    </div>
  );
}
