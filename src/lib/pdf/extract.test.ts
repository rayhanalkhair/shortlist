import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RESUME_LINE, makePdf } from "../../../test/pdf/make-pdf";
import { PDF_MAX_BYTES, PDF_MAX_PAGES, PDF_MIN_TEXT_CHARS, extractPdfText } from "./extract";

const text = (n: number) => Array.from({ length: n }, () => RESUME_LINE);
const msg = (r: { ok: boolean; error?: { message: string } }) =>
  r.ok ? "" : (r.error?.message ?? "");

describe("extractPdfText: accepted input", () => {
  it("reads the text of a normal two-page PDF, in page order", async () => {
    const res = await extractPdfText(
      makePdf([
        [RESUME_LINE, "PAGE-ONE"],
        [RESUME_LINE, "PAGE-TWO"],
      ]),
    );
    expect(res.ok ? "ok" : res.error.message).toBe("ok");
    if (!res.ok) return;
    expect(res.data).toContain("PAGE-ONE");
    expect(res.data).toContain("PAGE-TWO");
    expect(res.data.indexOf("PAGE-ONE")).toBeLessThan(res.data.indexOf("PAGE-TWO"));
  });

  it("accepts exactly the page cap", async () => {
    const res = await extractPdfText(makePdf(text(PDF_MAX_PAGES)));
    expect(res.ok).toBe(true);
  });
});

describe("extractPdfText: rejected input, each with its own message", () => {
  it("rejects bytes that are not a PDF, whatever they are called", async () => {
    const cases: Record<string, Uint8Array> = {
      text: new TextEncoder().encode("Just some pasted resume text ".repeat(20)),
      png: Uint8Array.from([
        0x89,
        0x50,
        0x4e,
        0x47,
        0x0d,
        0x0a,
        0x1a,
        0x0a,
        ...Array.from({ length: 300 }, () => 1),
      ]),
      exe: Uint8Array.from([0x4d, 0x5a, ...Array.from({ length: 300 }, () => 2)]),
      empty: new Uint8Array(0),
      // The marker must be the first bytes; junk before it is not tolerated.
      junkFirst: new TextEncoder().encode(`xx%PDF-1.4\n${"a".repeat(300)}`),
    };
    for (const [name, bytes] of Object.entries(cases)) {
      const res = await extractPdfText(bytes);
      expect(res.ok, name).toBe(false);
      expect(msg(res), name).toMatch(/not a PDF/i);
    }
  });

  it("rejects a file over the size cap before reading it", async () => {
    const big = new Uint8Array(PDF_MAX_BYTES + 1);
    big.set(new TextEncoder().encode("%PDF-1.4\n"));
    const res = await extractPdfText(big);
    expect(res.ok).toBe(false);
    expect(msg(res)).toMatch(/4 MB/);
    expect(msg(res)).not.toMatch(/not a PDF/i);
  });

  it("accepts a file of exactly the size cap as far as size goes", async () => {
    const edge = new Uint8Array(PDF_MAX_BYTES);
    edge.set(new TextEncoder().encode("%PDF-1.4\n"));
    const res = await extractPdfText(edge);
    // It is not a readable PDF, but the failure must not be the size message.
    expect(msg(res)).not.toMatch(/4 MB/);
  });

  it("rejects more pages than the cap, naming the cap", async () => {
    const res = await extractPdfText(makePdf(text(PDF_MAX_PAGES + 1)));
    expect(res.ok).toBe(false);
    expect(msg(res)).toMatch(/more than 10 pages/i);
  });

  it("rejects a scanned PDF (no text) and tells the owner to paste the text", async () => {
    const res = await extractPdfText(makePdf([null, null]));
    expect(res.ok).toBe(false);
    expect(msg(res)).toMatch(/scan|paste/i);
    expect(msg(res)).not.toMatch(/not a PDF|pages/i);
  });

  it("treats a PDF with only a few words as scanned (below the character floor)", async () => {
    const res = await extractPdfText(makePdf(["Hi"]));
    expect(res.ok).toBe(false);
    expect(msg(res)).toMatch(/paste/i);
    expect(PDF_MIN_TEXT_CHARS).toBe(200);
  });

  it("rejects a corrupt PDF with a readable message, not a crash", async () => {
    const bytes = new TextEncoder().encode(`%PDF-1.4\n${"garbage ".repeat(100)}`);
    const res = await extractPdfText(bytes);
    expect(res.ok).toBe(false);
    expect(msg(res)).toMatch(/could not read/i);
  });

  it("gives up after the timeout and says so", async () => {
    const res = await extractPdfText(makePdf(text(1)), {
      timeoutMs: 30,
      load: () => new Promise(() => undefined), // never settles
    });
    expect(res.ok).toBe(false);
    expect(msg(res)).toMatch(/took too long/i);
  });
});

describe("nothing is written to disk", () => {
  it("the PDF modules do not use the file system, temp folders or child processes", () => {
    for (const file of ["src/lib/pdf/extract.ts", "src/features/imports/input.ts"]) {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(
        /node:fs|from "fs"|writeFile|createWriteStream|tmpdir|node:os|child_process/,
      );
    }
  });
});
