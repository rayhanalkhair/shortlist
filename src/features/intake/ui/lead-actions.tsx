"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, use, useState, useTransition, type ReactNode } from "react";
import { ActionError } from "@/components/action-error";
import { Button } from "@/components/ui/button";
import type { Result } from "@/lib/result";
import { changeLeadStatus, rankLeads, readMail, saveLeadAsJob } from "../actions";

const Announce = createContext<(message: string) => void>(() => undefined);

/**
 * An action often removes the row, and the button, that started it. What happened is said here,
 * which stays, and focus goes to the page heading.
 */
export function LeadsFeedback({ children }: { children: ReactNode }) {
  const [note, setNote] = useState("");
  return (
    <Announce
      value={(message) => {
        setNote(message);
        document.getElementById("leads-heading")?.focus();
      }}
    >
      {children}
      <p role="status" className="text-muted-foreground text-[13px]">
        {note}
      </p>
    </Announce>
  );
}

/** One server action from a button: pending state, the error it returned, then a fresh page. */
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
  return { run, pending, error };
}

/** A feed gave the posting, so one press saves and reads it. */
export function SaveLeadButton({ id, title }: { id: string; title: string }) {
  const t = useTranslations("leads");
  const router = useRouter();
  const { run, pending, error } = useAction();
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="max-sm:h-11"
        aria-label={t("promoteNamed", { title })}
        aria-disabled={pending}
        aria-busy={pending}
        onClick={() => {
          run(
            () => saveLeadAsJob({ leadId: id, text: "" }),
            ({ jobId }) => {
              router.push(`/jobs/${jobId}`);
            },
          );
        }}
      >
        {pending ? t("saving") : t("promote")}
      </Button>
      <p role="status" className="sr-only">
        {pending ? t("saving") : ""}
      </p>
      {error ? (
        <>
          <ActionError {...error} />
          <Link
            href={`/jobs/new?lead=${id}`}
            className="inline-flex min-h-6 items-center text-[13px] underline underline-offset-4"
          >
            {t("paste")}
          </Link>
        </>
      ) : null}
    </>
  );
}

export function RankButton({ count }: { count: number }) {
  const t = useTranslations("leads");
  const { run, pending, error } = useAction();
  const announce = use(Announce);
  return (
    <div className="flex flex-col items-start gap-2">
      {error ? <ActionError {...error} /> : null}
      {count > 0 ? (
        <Button
          variant="outline"
          aria-disabled={pending}
          aria-busy={pending}
          onClick={() => {
            run(
              () => rankLeads({}),
              ({ scored, waiting }) => {
                announce(scored === 0 ? t("rankedNone") : t("ranked", { scored, waiting }));
              },
            );
          }}
        >
          {pending ? t("ranking") : t("rank", { count })}
        </Button>
      ) : null}
      <p role="status" className="sr-only">
        {pending ? t("ranking") : ""}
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
  const announce = use(Announce);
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
          run(
            () => changeLeadStatus({ id, status: to }),
            () => {
              announce(t(`${key}Done`, { title }));
            },
          );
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
  const announce = use(Announce);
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
          run(
            () => readMail({ id }),
            ({ added }) => {
              announce(t("done", { added }));
            },
          );
        }}
      >
        {pending ? t("reading") : t("read")}
      </Button>
      {error ? <ActionError {...error} /> : null}
    </div>
  );
}
