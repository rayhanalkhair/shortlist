import { describe, expect, it } from "vitest";
import { RESUME_LINE, makePdf } from "../../../test/pdf/make-pdf";
import { IMPORT_TEXT_MAX_CHARS, readImportInput } from "./input";

const form = (entries: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
};
const pdfFile = (bytes: Uint8Array, name = "cv.pdf") =>
  new File([bytes as BlobPart], name, { type: "application/pdf" });
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? null : r.error?.code);

describe("readImportInput", () => {
  it("reads a PDF upload into text with source `pdf`", async () => {
    const lines = Array.from({ length: 3 }, () => RESUME_LINE);
    const res = await readImportInput(form({ file: pdfFile(makePdf(lines)) }));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.source).toBe("pdf");
      expect(res.data.text).toContain("Frontend Engineer");
    }
  });

  it("uses pasted text with source `text`", async () => {
    const res = await readImportInput(form({ text: "Ana Putri\n".repeat(30) }));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.source).toBe("text");
  });

  it("rejects pasted text over the cap and an empty form", async () => {
    const long = await readImportInput(form({ text: "a".repeat(IMPORT_TEXT_MAX_CHARS + 1) }));
    expect(code(long)).toBe("validation");
    expect(IMPORT_TEXT_MAX_CHARS).toBe(20_000);
    expect(code(await readImportInput(form({})))).toBe("validation");
    expect(code(await readImportInput(form({ text: "   " })))).toBe("validation");
  });

  it("judges an upload by its bytes, not its name or declared type", async () => {
    const fake = new File(["MZ not a pdf at all"], "resume.pdf", { type: "application/pdf" });
    const res = await readImportInput(form({ file: fake }));
    expect(code(res)).toBe("validation");
    expect(res.ok ? "" : res.error.message).toMatch(/not a PDF/i);
  });

  it("rejects a file that is too big without reading its content", async () => {
    // A File whose size exceeds the cap; `arrayBuffer` must never be called.
    const huge = new File(["%PDF-1.4"], "cv.pdf");
    Object.defineProperty(huge, "size", { value: 4 * 1024 * 1024 + 1 });
    huge.arrayBuffer = () => {
      throw new Error("must not read an oversized file");
    };
    const res = await readImportInput(form({ file: huge }));
    expect(code(res)).toBe("validation");
    expect(res.ok ? "" : res.error.message).toMatch(/4 MB/);
  });

  it("prefers the file when both a file and text are sent, and ignores a non-file `file` field", async () => {
    const both = await readImportInput(
      form({ file: new File(["MZ"], "x.pdf"), text: "Ana Putri\n".repeat(30) }),
    );
    expect(code(both)).toBe("validation"); // the file was used, and it is not a PDF
    const stringFile = await readImportInput(
      form({ file: "not a file", text: "Ana\n".repeat(80) }),
    );
    expect(stringFile.ok).toBe(true);
  });
});
