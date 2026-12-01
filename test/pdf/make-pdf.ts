/**
 * Builds small, valid PDFs for tests: no files, no fixtures on disk. Each page is either a line of
 * Helvetica text or empty (which stands in for a scanned page: it has no extractable text).
 */
export function makePdf(pages: (string | string[] | null)[]): Uint8Array {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body); // object number = index + 1

  // 1: catalog, 2: pages, 3: font, then per page: page object + content stream.
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const firstPage = 4;
  const kids = pages.map((_, i) => `${String(firstPage + i * 2)} 0 R`).join(" ");
  add(`<< /Type /Pages /Kids [${kids}] /Count ${String(pages.length)} >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  for (const [i, text] of pages.entries()) {
    const contentObj = firstPage + i * 2 + 1;
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${String(contentObj)} 0 R >>`,
    );
    const escape = (line: string) => line.replace(/[\\()]/g, (c) => `\\${c}`);
    const lines = text === null ? [] : Array.isArray(text) ? text : [text];
    const stream =
      lines.length === 0
        ? ""
        : `BT /F1 12 Tf 14 TL 72 720 Td ${lines.map((l) => `(${escape(l)}) Tj T*`).join(" ")} ET`;
    add(`<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`);
  }

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [i, body] of objects.entries()) {
    offsets.push(out.length);
    out += `${String(i + 1)} 0 obj\n${body}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

/** A line of resume-like text long enough that a few pages clear the 200-character floor. */
export const RESUME_LINE =
  "Ana Putri, Frontend Engineer at Acme in Jakarta. Built a design system in React and TypeScript.";
