import { PDF_MAX_BYTES, extractPdfText } from "@/lib/pdf/extract";
import { fail, ok, type Result } from "@/lib/result";
import type { ImportSource } from "./service";

/** Outer limit on pasted text; the parse service then applies the tighter 10,000-character AI budget. */
export const IMPORT_TEXT_MAX_CHARS = 20_000;

export interface ImportInput {
  source: ImportSource;
  text: string;
}

/**
 * Turns the import form into resume text. A `file` field wins over `text`. The upload is judged by
 * its bytes (see `extractPdfText`), never by its name or declared type, and its size is checked
 * before its content is read. Nothing is stored.
 */
export async function readImportInput(form: FormData): Promise<Result<ImportInput>> {
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > PDF_MAX_BYTES) {
      return fail(
        "validation",
        "That file is over 4 MB. Export a smaller PDF or paste the text instead.",
      );
    }
    const extracted = await extractPdfText(new Uint8Array(await file.arrayBuffer()));
    if (!extracted.ok) return extracted;
    return ok({ source: "pdf", text: extracted.data });
  }

  const text = form.get("text");
  if (typeof text === "string" && text.trim() !== "") {
    if (text.length > IMPORT_TEXT_MAX_CHARS) {
      return fail(
        "validation",
        `That text is over ${IMPORT_TEXT_MAX_CHARS.toLocaleString("en-US")} characters. Paste only the resume.`,
      );
    }
    return ok({ source: "text", text });
  }
  return fail("validation", "Upload a PDF or paste your resume text.");
}
