"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { APP } from "@/config/app";
import { bookmarkletHref } from "../bookmarklet";

/** React refuses `javascript:` links, so the address is set on the element after it renders. */
export function InstallCapture() {
  const t = useTranslations("settings.capture");
  const uid = useId();
  const link = useRef<HTMLAnchorElement>(null);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [clicked, setClicked] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const href = bookmarkletHref(window.location.origin);
      link.current?.setAttribute("href", href);
      setCode(href);
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  const name = t("bookmark", { app: APP.name });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-semibold tracking-tight">{t("title")}</h2>
        <p className="text-muted-foreground">{t("lead")}</p>
      </div>
      <div className="flex flex-col items-start gap-2">
        <p>{t("drag")}</p>
        <a
          ref={link}
          className={buttonVariants({ variant: "outline" })}
          onClick={(event) => {
            // On this page it would only capture the settings themselves.
            event.preventDefault();
            setClicked(true);
          }}
          href="#capture-bookmark"
        >
          {name}
        </a>
        <p role="status" className="text-muted-foreground text-xs">
          {clicked ? t("dragNotClick") : ""}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={uid} className="text-[13px] font-medium">
          {t("code")}
        </label>
        <Textarea
          id={uid}
          readOnly
          value={code}
          className="h-24 font-mono text-xs break-all"
          onFocus={(event) => {
            event.target.select();
          }}
        />
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            const failed = () => {
              setNote(t("copyFailed"));
            };
            try {
              void navigator.clipboard.writeText(code).then(() => {
                setNote(t("copied"));
              }, failed);
            } catch {
              failed();
            }
          }}
        >
          {t("copy")}
        </Button>
        <p role="status" className="text-muted-foreground text-xs">
          {note}
        </p>
      </div>
      <ol className="list-decimal pl-5">
        <li>{t("step1")}</li>
        <li>{t("step2")}</li>
        <li>{t("step3")}</li>
      </ol>
      <p className="text-muted-foreground">{t("fallback")}</p>
    </div>
  );
}
