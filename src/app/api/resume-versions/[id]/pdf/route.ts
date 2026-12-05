import { pdfFileName, renderResumePdf } from "@/features/resumes/pdf/ats-en";
import { getVersion } from "@/features/resumes/service";
import { withOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

/** A saved resume as a PDF, for its owner only. Another owner's version looks like no version. */
export const GET = withOwner<{ params: Promise<{ id: string }> }>(async (_req, owner, context) => {
  const { id } = await context.params;
  const version = isUuid(id) ? await getVersion(getDb(), owner.ownerId, id) : null;
  if (!version?.doc) {
    return Response.json(
      { error: { code: "not_found", message: "That resume no longer exists." } },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }
  const pdf = await renderResumePdf(version.doc, version.row.status === "draft");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${pdfFileName(version.doc, version.row.version)}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
