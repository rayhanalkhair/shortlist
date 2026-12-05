"use client";

import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * A value to paste into someone else's form (D12: copy, never autofill). When the clipboard is not
 * available the text is selected, so the person can copy it with the keyboard.
 */
export function CopyField({
  label,
  text,
  blocked = false,
}: {
  label: string;
  text: string;
  /** The text may not be copied as it is; the caller says why. */
  blocked?: boolean;
}) {
  const t = useTranslations("copy");
  const id = useId();
  const value = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "selected">("idle");

  const copy = async () => {
    if (blocked) return;
    // Cleared first, so a second copy is announced again.
    setState("idle");
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      if (value.current) window.getSelection()?.selectAllChildren(value.current);
      setState("selected");
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-label`} className="font-semibold break-words">
          {label}
        </h3>
        <Button
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          aria-label={t("named", { name: label })}
          disabled={blocked}
          focusableWhenDisabled
          onClick={() => void copy()}
        >
          {state === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
          {t("copy")}
        </Button>
      </div>
      <p
        ref={value}
        aria-labelledby={`${id}-label`}
        className="bg-muted rounded-lg px-3 py-2 break-words whitespace-pre-wrap"
      >
        {text}
      </p>
      <p role="status" className="text-muted-foreground text-xs">
        {state === "copied" ? t("copied") : state === "selected" ? t("selected") : ""}
      </p>
    </div>
  );
}
