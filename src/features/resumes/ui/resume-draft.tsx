"use client";

import type { ReactNode } from "react";
import { DraftView } from "@/components/draft-view";
import { freezeResume } from "../actions";
import type { ResumeDoc } from "../schema";
import { EditForm } from "./edit-form";

/** A resume draft wired to its actions. */
export function ResumeDraft({
  id,
  doc,
  revision,
  errors,
  warnings,
  children,
}: {
  id: string;
  doc: ResumeDoc;
  revision: string;
  errors: string[];
  warnings: string[];
  children: ReactNode;
}) {
  return (
    <DraftView
      namespace="resumes"
      pdfHref={`/api/resume-versions/${id}/pdf`}
      revision={revision}
      errors={errors}
      warnings={warnings}
      freeze={(acknowledged) => freezeResume({ id, acknowledged, revision })}
      editForm={(controls) => <EditForm id={id} doc={doc} revision={revision} {...controls} />}
    >
      {children}
    </DraftView>
  );
}
