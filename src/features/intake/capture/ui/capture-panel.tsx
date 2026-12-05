"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { JOB_MAX_CHARS } from "@/features/jobs/prompt";
import { saveCapture } from "../../actions";
import {
  dropCapture,
  keepCapture,
  parseFragment,
  READY_MESSAGE,
  readMessage,
  restoreCapture,
  type Capture,
} from "../payload";

/** How long to wait for the opening page before saying that nothing came. */
const WAIT_MS = 10_000;
const PREVIEW_CHARS = 600;

type State =
  | { kind: "loading" | "waiting" | "nothing" | "silent" | "malformed" }
  | { kind: "ready"; capture: Capture };

export function CapturePanel({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations("capture");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let timer: number | undefined;
    let listener: ((event: MessageEvent) => void) | undefined;
    const stop = () => {
      if (listener) window.removeEventListener("message", listener);
      listener = undefined;
      window.clearTimeout(timer);
    };
    const show = (capture: Capture) => {
      keepCapture(window.sessionStorage, capture, Date.now());
      setState({ kind: "ready", capture });
    };
    const start = window.setTimeout(() => {
      const fragment = parseFragment(window.location.hash);
      if (fragment) {
        // Out of the address bar and history once read.
        window.history.replaceState(window.history.state, "", window.location.pathname);
        if (fragment === "malformed") setState({ kind: "malformed" });
        else show({ page: fragment.page, checked: false });
        return;
      }
      const kept = restoreCapture(window.sessionStorage, Date.now());
      if (kept) {
        setState({ kind: "ready", capture: kept });
        return;
      }
      const opener = window.opener as Window | null;
      if (!opener) {
        setState({ kind: "nothing" });
        return;
      }
      listener = (event) => {
        const read = readMessage(event, opener);
        if (!read) return;
        // The first answer is the one: what is on screen is what Save sends.
        stop();
        if (read === "malformed") setState({ kind: "malformed" });
        else show({ page: read.page, checked: true });
      };
      window.addEventListener("message", listener);
      setState({ kind: "waiting" });
      timer = window.setTimeout(() => {
        setState({ kind: "silent" });
      }, WAIT_MS);
      // No data in this message, and the opener may be any job site.
      opener.postMessage({ type: READY_MESSAGE }, "*");
    }, 0);
    return () => {
      window.clearTimeout(start);
      stop();
    };
  }, []);

  if (state.kind !== "ready") {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role={state.kind === "malformed" ? "alert" : "status"}>{t(state.kind)}</p>
        {state.kind === "loading" || state.kind === "waiting" ? null : (
          <Link
            href={signedIn ? "/settings/capture" : "/sign-in?next=capture"}
            className={buttonVariants({ variant: "outline" })}
          >
            {signedIn ? t("setup") : t("signIn")}
          </Link>
        )}
      </div>
    );
  }

  const { page, checked } = state.capture;

  const save = () => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await saveCapture({ page, link: checked || confirmed });
        if (result.ok) {
          dropCapture(window.sessionStorage);
          router.push(`/jobs/${result.data.jobId}${result.data.existing ? "?existing=1" : ""}`);
          return;
        }
        if (result.error.code === "unauthorized") {
          keepCapture(window.sessionStorage, state.capture, Date.now());
          router.replace("/sign-in?next=capture");
          return;
        }
        setError({ message: result.error.message, blocked: result.error.code === "limit" });
      } catch {
        setError({ message: tErr("generic"), blocked: false });
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="text-muted-foreground">
        {t("check")}
      </p>
      <dl className="ring-border flex flex-col gap-3 rounded-2xl p-4 ring-1">
        <div>
          <dt className="text-muted-foreground text-xs">{t("address")}</dt>
          {checked ? (
            <dd className="text-base font-semibold break-all">{new URL(page.url).host}</dd>
          ) : null}
          <dd className="text-[13px] break-all">{page.url}</dd>
          {checked ? (
            <dd className="text-muted-foreground text-xs">{t("checked")}</dd>
          ) : (
            <dd className="bg-warning-soft text-warning mt-1 rounded-lg px-3 py-2 text-[13px]">
              {t("unchecked")}
            </dd>
          )}
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">{t("pageTitle")}</dt>
          <dd className="break-words">{page.title || t("noTitle")}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">{t("length")}</dt>
          <dd className="tabular">{t("characters", { count: page.text.length })}</dd>
          {page.text.length > JOB_MAX_CHARS ? (
            <dd className="text-[13px]">{t("cut", { max: JOB_MAX_CHARS })}</dd>
          ) : null}
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">{t("start")}</dt>
          <dd className="text-[13px] break-words whitespace-pre-line">
            {page.text.slice(0, PREVIEW_CHARS)}
            {page.text.length > PREVIEW_CHARS ? "…" : ""}
          </dd>
        </div>
      </dl>
      {!checked && signedIn ? (
        <label className="flex min-h-11 items-start gap-2 text-[13px]">
          <input
            type="checkbox"
            className="accent-primary mt-0.5 size-4 shrink-0"
            checked={confirmed}
            onChange={(event) => {
              setConfirmed(event.target.checked);
            }}
          />
          <span className="break-all">{t("confirmLink", { host: new URL(page.url).host })}</span>
        </label>
      ) : null}
      {error ? <ActionError {...error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        {signedIn ? (
          <Button aria-disabled={pending} aria-busy={pending} onClick={save}>
            {pending ? t("saving") : t("save")}
          </Button>
        ) : (
          <Link href="/sign-in?next=capture" className={buttonVariants()}>
            {t("signInToSave")}
          </Link>
        )}
        <Button
          variant="ghost"
          disabled={pending}
          onClick={() => {
            dropCapture(window.sessionStorage);
            setError(null);
            setState({ kind: "nothing" });
          }}
        >
          {t("discard")}
        </Button>
      </div>
      <p role="status" className="text-muted-foreground text-xs">
        {pending ? t("savingNote") : t("quota")}
      </p>
    </div>
  );
}
