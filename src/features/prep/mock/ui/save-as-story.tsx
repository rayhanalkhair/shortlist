"use client";

import { Star } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ItemChoice } from "@/features/prep/stories/ui/item-picker";
import { StoryForm } from "@/features/prep/stories/ui/story-form";
import { TITLE_MAX_CHARS } from "@/features/prep/stories/schema";
import { saveAnswerAsStory } from "../actions";
import type { TurnView } from "./view";

type State = "closed" | "open" | "saved";

/**
 * Turn one answer into a STAR draft. The person sorts their own words into the parts, so nothing
 * is rewritten and no AI is used.
 */
export function SaveAsStory({ turn, items }: { turn: TurnView; items: ItemChoice[] }) {
  const t = useTranslations("mock.save");
  const [state, setState] = useState<State>("closed");
  const button = useRef<HTMLButtonElement>(null);
  const saved = useRef<HTMLParagraphElement>(null);
  const was = useRef<State>("closed");

  useEffect(() => {
    if (state === "saved") saved.current?.focus();
    if (state === "closed" && was.current === "open") button.current?.focus();
    was.current = state;
  }, [state]);

  if (state === "saved") {
    return (
      <p ref={saved} role="status" tabIndex={-1} className="rounded text-[13px]">
        {t("saved")}{" "}
        <Link href="/prep/stories" className="text-primary rounded underline">
          {t("link")}
        </Link>
      </p>
    );
  }

  if (state === "open") {
    return (
      <div className="self-stretch">
        <StoryForm
          items={items}
          from={{
            values: {
              title: turn.question.slice(0, TITLE_MAX_CHARS),
              situation: "",
              task: "",
              action: turn.answer,
              result: "",
              tags: [],
              itemIds: [],
            },
            note: t("note"),
            save: (story) => saveAnswerAsStory({ turnId: turn.id, story }),
          }}
          done={() => {
            setState("saved");
          }}
          cancel={() => {
            setState("closed");
          }}
        />
      </div>
    );
  }

  return (
    <Button
      ref={button}
      variant="outline"
      className="self-start"
      aria-label={t("openNamed", { question: turn.question })}
      onClick={() => {
        setState("open");
      }}
    >
      <Star aria-hidden />
      {t("open")}
    </Button>
  );
}
