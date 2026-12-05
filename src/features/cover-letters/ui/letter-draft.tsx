"use client";

import type { ReactNode } from "react";
import { DraftView } from "@/components/draft-view";
import { freezeCoverLetter } from "../actions";
import type { CoverLetterDoc } from "../schema";
import { LetterEditForm } from "./edit-form";

/** A cover letter draft wired to its actions. */
export function LetterDraft({
  id,
  doc,
  revision,
  errors,
  warnings,
  children,
}: {
  id: string;
  doc: CoverLetterDoc;
  revision: string;
  errors: string[];
  warnings: string[];
  children: ReactNode;
}) {
  return (
    <DraftView
      namespace="coverLetters"
      pdfHref={`/api/cover-letters/${id}/pdf`}
      revision={revision}
      errors={errors}
      warnings={warnings}
      freeze={(acknowledged) => freezeCoverLetter({ id, acknowledged, revision })}
      editForm={(controls) => (
        <LetterEditForm id={id} doc={doc} revision={revision} {...controls} />
      )}
    >
      {children}
    </DraftView>
  );
}
