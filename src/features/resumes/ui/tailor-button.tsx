"use client";

import { useTranslations } from "next-intl";
import { AiWriteButton } from "@/components/ai-write-button";
import { tailor } from "../actions";

export function TailorButton({ jobId, again }: { jobId: string; again: boolean }) {
  const t = useTranslations("resumes");
  return (
    <AiWriteButton
      write={(key) => tailor({ jobId, key })}
      base="/resumes"
      outline={again}
      label={again ? t("again") : t("tailor")}
      writing={t("writing")}
      note={t("uses")}
    />
  );
}
