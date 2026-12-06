import { AUDIO_LIMITS } from "@/config/ai";
import { voiceSession } from "@/features/prep/mock/voice";
import { getAiClient } from "@/lib/ai";
import { parseSeconds, readCapped, sniffAudio } from "@/lib/ai/audio";
import { withOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import type { ErrorCode } from "@/lib/result";

/** Whisper is an AI call: the segment repeats the platform limit as a literal. */
export const maxDuration = 60;

const HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" } as const;
const STATUS: Record<ErrorCode, number> = {
  validation: 422,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  upstream: 502,
  limit: 429,
  schema: 502,
  truncated: 502,
};

const refuse = (status: number, code: ErrorCode, message: string) =>
  Response.json({ error: { code, message } }, { status, headers: HEADERS });

/**
 * One recording in, its words out. The body is the recording itself and `x-audio-seconds` is the
 * length the browser measured. The audio is held in memory for this request only: it is never
 * written to disk, stored or logged.
 */
export const POST = withOwner<{ params: Promise<{ sessionId: string }> }>(
  async (req, owner, context) => {
    const { sessionId } = await context.params;
    const session = await voiceSession(getDb(), owner.ownerId, sessionId);
    if (!session.ok)
      return refuse(STATUS[session.error.code], session.error.code, session.error.message);

    const claimed = req.headers.get("x-audio-seconds");
    const seconds = parseSeconds(claimed);
    if (seconds === null) {
      const over = claimed !== null && Number(claimed) > AUDIO_LIMITS.maxAnswerSeconds;
      return over
        ? refuse(422, "validation", "That recording is too long. Keep an answer under two minutes.")
        : refuse(400, "validation", "The recording length is missing or not a number.");
    }

    const tooBig = refuse(413, "validation", "That recording is too large. Keep it shorter.");
    const declared = Number(req.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > AUDIO_LIMITS.maxUploadBytes) return tooBig;
    const audio = await readCapped(req.body, AUDIO_LIMITS.maxUploadBytes);
    if (audio === null) return tooBig;
    if (audio.length === 0) return refuse(400, "validation", "The recording is empty.");

    const sniffed = sniffAudio(audio);
    if (!sniffed) {
      return refuse(415, "validation", "That is not a recording the app can read.");
    }

    const result = await getAiClient().transcribe({
      ownerId: owner.ownerId,
      targetId: session.data.id,
      audio,
      container: sniffed.container,
      clientSeconds: seconds,
    });
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: STATUS[result.error.code], headers: HEADERS },
      );
    }
    return Response.json({ text: result.data.text }, { headers: HEADERS });
  },
);
