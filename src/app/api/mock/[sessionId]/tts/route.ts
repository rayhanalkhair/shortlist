import { z } from "zod";
import { questionToSpeak } from "@/features/prep/mock/voice";
import { getAiClient } from "@/lib/ai";
import { readCapped } from "@/lib/ai/audio";
import { withOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import type { ErrorCode } from "@/lib/result";

/** Orpheus is an AI call: the segment repeats the platform limit as a literal. */
export const maxDuration = 60;

const HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" } as const;
const STATUS: Partial<Record<ErrorCode, number>> = {
  validation: 422,
  not_found: 404,
  conflict: 409,
  limit: 429,
};

/** Only the question's number is read. Any other field, text included, is dropped by `z.object`. */
const Body = z.object({ seq: z.number().int().positive() });
const BODY_MAX_BYTES = 1024;

const refuse = (status: number, code: ErrorCode, message: string) =>
  Response.json({ error: { code, message } }, { status, headers: HEADERS });

/**
 * A question as speech. The words come from the database, found by the session and the question's
 * number; the browser cannot choose what is spoken. A failure answers with an error and the screen
 * keeps showing the question as text.
 */
export const POST = withOwner<{ params: Promise<{ sessionId: string }> }>(
  async (req, owner, context) => {
    const { sessionId } = await context.params;
    // Only a script of this app sends JSON: a form or text post from another site is refused.
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return refuse(415, "validation", "Send the question number as JSON.");
    }
    const raw = await readCapped(req.body, BODY_MAX_BYTES);
    let parsed: z.ZodSafeParseResult<z.infer<typeof Body>>;
    try {
      parsed = Body.safeParse(JSON.parse(new TextDecoder().decode(raw ?? new Uint8Array())));
    } catch {
      return refuse(400, "validation", "Send the question number.");
    }
    if (!parsed.success) return refuse(400, "validation", "Send the question number.");

    const question = await questionToSpeak(getDb(), owner.ownerId, sessionId, parsed.data.seq);
    if (!question.ok) {
      return refuse(
        STATUS[question.error.code] ?? 404,
        question.error.code,
        question.error.message,
      );
    }
    const speech = await getAiClient().speak({
      ownerId: owner.ownerId,
      targetId: sessionId,
      text: question.data.text,
    });
    if (!speech.ok) {
      return Response.json(
        { error: speech.error },
        { status: STATUS[speech.error.code] ?? 502, headers: HEADERS },
      );
    }
    return new Response(speech.data.body, {
      headers: { ...HEADERS, "content-type": speech.data.contentType },
    });
  },
);
