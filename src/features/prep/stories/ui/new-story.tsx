"use client";

import { Pencil, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { writeStoryDraft } from "../actions";
import { ItemPicker, type ItemChoice } from "./item-picker";
import { StoryForm } from "./story-form";

/** The two ways to add a story: an AI draft from chosen entries, or typing it. */
export function NewStory({ items }: { items: ItemChoice[] }) {
  const t = useTranslations("stories");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const uid = useId();
  const [chosen, setChosen] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const writeButton = useRef<HTMLButtonElement>(null);
  const wasWriting = useRef(false);

  useEffect(() => {
    if (wasWriting.current && !writing) writeButton.current?.focus();
    wasWriting.current = writing;
  }, [writing]);

  const draft = () => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await writeStoryDraft({ itemIds: chosen, note });
        if (result.ok) {
          setChosen([]);
          setNote("");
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

  const close = () => {
    setWriting(false);
  };

  if (writing) {
    return (
      <StoryForm
        items={items}
        done={() => {
          close();
          router.refresh();
        }}
        cancel={close}
      />
    );
  }

  return (
    <section aria-labelledby="new-story" className="bg-muted flex flex-col gap-3 rounded-xl p-4">
      <h2 id="new-story" className="text-xl font-semibold tracking-tight">
        {t("new")}
      </h2>
      {items.length === 0 ? (
        <Link href="/profile" className="text-primary self-start rounded underline">
          {t("addEntries")}
        </Link>
      ) : (
        <>
          <ItemPicker items={items} chosen={chosen} onChange={setChosen} />
          <FormField id={`${uid}-note`} label={t("note")}>
            <Textarea
              id={`${uid}-note`}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
          </FormField>
        </>
      )}
      {error ? <ActionError {...error} /> : null}
      <div className="flex flex-wrap gap-2">
        {items.length > 0 ? (
          <Button aria-disabled={pending} aria-busy={pending} onClick={draft}>
            <Sparkles aria-hidden />
            {pending ? t("drafting") : t("draft")}
          </Button>
        ) : null}
        <Button
          ref={writeButton}
          variant="outline"
          onClick={() => {
            setError(null);
            setWriting(true);
          }}
        >
          <Pencil aria-hidden />
          {t("write")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">{t("uses")}</p>
      <p role="status" className="sr-only">
        {pending ? t("drafting") : ""}
      </p>
    </section>
  );
}
