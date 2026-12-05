"use client";

import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { submitGuestReview } from "../../actions";
import { COMMENT_MAX, COMMENTS_PER_LINK, NAME_MAX, type ShareSection } from "../../schema";

interface Draft {
  key: number;
  section: ShareSection;
  text: string;
}

/** A reviewer's comments, kept in the browser until they are sent together (S22). */
export function ReviewForm({ token, sections }: { token: string; sections: ShareSection[] }) {
  const t = useTranslations("reviewer");
  const router = useRouter();
  const [name, setName] = useState("");
  const [section, setSection] = useState<ShareSection>(sections[0] ?? "general");
  const [text, setText] = useState("");
  const [list, setList] = useState<Draft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();
  const next = useRef(0);
  const box = useRef<HTMLTextAreaElement>(null);

  // The form goes away once sent, so the keyboard moves to what replaced it.
  const thanked = useCallback((element: HTMLParagraphElement | null) => element?.focus(), []);

  const add = () => {
    setNote("");
    if (!text.trim()) {
      setError(t("needComment"));
      return;
    }
    if (list.length >= COMMENTS_PER_LINK) {
      setError(t("tooMany"));
      return;
    }
    next.current += 1;
    setList([...list, { key: next.current, section, text: text.trim() }]);
    setText("");
    setError(null);
    setNote(t("added"));
    box.current?.focus();
  };

  const send = () => {
    setNote("");
    if (!name.trim()) {
      setError(t("needName"));
      return;
    }
    if (text.trim()) {
      setError(t("unadded"));
      return;
    }
    if (list.length === 0) {
      setError(t("needOne"));
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await submitGuestReview({
          token,
          name,
          comments: list.map(({ section, text }) => ({ section, text })),
        });
        if (result.ok) {
          setSent(true);
          return;
        }
        setError(result.error.message);
        // The link stopped working while the page was open: show what a new visitor would see.
        if (result.error.code === "not_found") router.refresh();
      } catch {
        setError(t("failed"));
      }
    });
  };

  if (sent) {
    return (
      <p
        ref={thanked}
        tabIndex={-1}
        role="status"
        className="bg-success-soft text-success rounded-lg p-3 font-medium"
      >
        {t("sent")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3.5">
      <FormField id="reviewer-name" label={t("name")} hint={t("nameHint")}>
        <Input
          id="reviewer-name"
          autoComplete="name"
          maxLength={NAME_MAX}
          aria-describedby="reviewer-name-message"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </FormField>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">{t("section")}</legend>
        <div className="flex flex-wrap gap-1">
          {sections.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === section}
              onClick={() => {
                setSection(s);
              }}
              className={cn(
                "focus-visible:ring-ring min-h-8 rounded-lg border px-2.5 text-[13px] font-medium outline-none focus-visible:ring-2 max-sm:min-h-11",
                s === section && "border-primary bg-teal-soft text-teal-soft-foreground",
              )}
            >
              {t(`sections.${s}`)}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reviewer-comment">{t("comment")}</Label>
        <Textarea
          id="reviewer-comment"
          ref={box}
          className="min-h-28"
          maxLength={COMMENT_MAX}
          placeholder={t("commentPlaceholder")}
          aria-describedby="reviewer-comment-count"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        <p id="reviewer-comment-count" className="text-muted-foreground text-xs">
          {t("count", { used: text.length })}
        </p>
      </div>

      <Button variant="outline" className="max-sm:h-11" onClick={add}>
        <Plus aria-hidden />
        {t("add")}
      </Button>
      <p role="status" className="sr-only">
        {note}
      </p>

      {list.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium">{t("yours", { total: list.length })}</h3>
          <ul className="flex flex-col divide-y">
            {list.map((c, i) => (
              <li key={c.key} className="flex items-start gap-2 py-2">
                <span className="bg-teal-soft text-teal-soft-foreground shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium">
                  {t(`sections.${c.section}`)}
                </span>
                <p className="min-w-0 flex-1 text-[13px] break-words whitespace-pre-wrap">
                  {c.text}
                </p>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="max-sm:size-11"
                  aria-label={t("remove", { n: i + 1 })}
                  onClick={() => {
                    setList(list.filter((d) => d.key !== c.key));
                    box.current?.focus();
                  }}
                >
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : null}
      <Button className="max-sm:h-11" disabled={pending} focusableWhenDisabled onClick={send}>
        {pending ? t("sending") : t("send")}
      </Button>
    </div>
  );
}
