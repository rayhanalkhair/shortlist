import { extractText, getDocumentProxy } from "unpdf";
import { fail, ok, type Result } from "@/lib/result";

/** Under Vercel's 4.5 MB request cap (spec §6.1; verify on a preview). */
export const PDF_MAX_BYTES = 4 * 1024 * 1024;
export const PDF_MAX_PAGES = 10;
export const PDF_TIMEOUT_MS = 10_000;
/** Less text than this means a scan or an image-only export (spec §6.1). */
export const PDF_MIN_TEXT_CHARS = 200;

const MESSAGES = {
  tooBig: "That file is over 4 MB. Export a smaller PDF or paste the text instead.",
  notPdf: "That file is not a PDF. Upload a PDF or paste the text instead.",
  tooManyPages: `That PDF has more than ${String(PDF_MAX_PAGES)} pages. Upload the first pages only or paste the text instead.`,
  scanned: "No text could be read from this PDF. If it is a scan, paste the text instead.",
  unreadable: "Could not read that PDF. Try another export or paste the text instead.",
  timeout: "Reading that PDF took too long. Try a simpler export or paste the text instead.",
} as const;

type LoadedPdf = Awaited<ReturnType<typeof getDocumentProxy>>;

export interface ExtractOptions {
  timeoutMs?: number;
  /** Test seam: replaces the PDF parser, for example to simulate one that hangs. */
  load?: (bytes: Uint8Array) => Promise<LoadedPdf>;
}

const MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const hasPdfMagic = (bytes: Uint8Array) => MAGIC.every((b, i) => bytes[i] === b);

class Timeout extends Error {}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Timeout());
    }, ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * Text of a PDF, read entirely in memory (nothing is written to disk and the bytes are never kept).
 * Checks, in order and each with its own message: size, the `%PDF-` marker at byte 0, page count,
 * a 10 s limit for the whole read, and a floor of extractable text. A file's name and declared
 * type are never consulted; only its bytes are.
 */
export async function extractPdfText(
  bytes: Uint8Array,
  { timeoutMs = PDF_TIMEOUT_MS, load }: ExtractOptions = {},
): Promise<Result<string>> {
  if (bytes.byteLength > PDF_MAX_BYTES) return fail("validation", MESSAGES.tooBig);
  if (!hasPdfMagic(bytes)) return fail("validation", MESSAGES.notPdf);

  let pdf: LoadedPdf | undefined;
  try {
    const outcome = await withTimeout(
      (async (): Promise<Result<string>> => {
        // pdf.js takes ownership of the buffer it is given, so hand it a copy.
        const copy = bytes.slice();
        pdf = await (load ?? defaultLoad)(copy);
        if (pdf.numPages > PDF_MAX_PAGES) return fail("validation", MESSAGES.tooManyPages);
        const { text } = await extractText(pdf, { mergePages: true });
        // Keep line breaks: they carry the resume's structure.
        const clean = text
          .replace(/[ \t]+/g, " ")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
        if (clean.length < PDF_MIN_TEXT_CHARS) return fail("validation", MESSAGES.scanned);
        return ok(clean);
      })(),
      timeoutMs,
    );
    return outcome;
  } catch (error) {
    if (error instanceof Timeout) return fail("validation", MESSAGES.timeout);
    return fail("validation", MESSAGES.unreadable);
  } finally {
    // Best effort: free the parser's memory whether or not the read finished.
    try {
      void Promise.resolve(pdf?.loadingTask.destroy()).catch(() => undefined);
    } catch {
      // nothing more to free
    }
  }
}

const defaultLoad = (bytes: Uint8Array) =>
  getDocumentProxy(bytes, {
    // Never reach for system fonts, and render nothing: only text is read.
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: false,
  });
