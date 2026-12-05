import { letterFileName, renderLetterPdf } from "@/features/cover-letters/pdf/letter";
import { getLetter } from "@/features/cover-letters/service";
import { withOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

/** A saved cover letter as a PDF, for its owner only. Another owner's looks like none. */
export const GET = withOwner<{ params: Promise<{ id: string }> }>(async (_req, owner, context) => {
  const { id } = await context.params;
  const letter = isUuid(id) ? await getLetter(getDb(), owner.ownerId, id) : null;
  if (!letter?.doc) {
    return Response.json(
      { error: { code: "not_found", message: "That cover letter no longer exists." } },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }
  const pdf = await renderLetterPdf(letter.doc, letter.row.status === "draft");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${letterFileName(letter.doc, letter.row.version)}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
