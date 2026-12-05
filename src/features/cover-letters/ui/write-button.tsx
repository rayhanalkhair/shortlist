"use client";

import { useTranslations } from "next-intl";
import { AiWriteButton } from "@/components/ai-write-button";
import { writeCoverLetter } from "../actions";

export function WriteLetterButton({ jobId, again }: { jobId: string; again: boolean }) {
  const t = useTranslations("coverLetters");
  return (
    <AiWriteButton
      write={(key) => writeCoverLetter({ jobId, key })}
      base="/cover-letters"
      outline={again}
      label={again ? t("again") : t("write")}
      writing={t("writing")}
      note={t("uses")}
    />
  );
}
