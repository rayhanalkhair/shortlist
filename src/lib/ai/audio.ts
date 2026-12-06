import { AUDIO_LIMITS } from "@/config/ai";

/** The containers a browser's MediaRecorder produces: Chrome and Firefox, Firefox and Safari. */
export type AudioContainer = "webm" | "ogg" | "mp4";

export interface SniffedAudio {
  container: AudioContainer;
  contentType: string;
  fileName: string;
}

const CONTAINERS: Record<AudioContainer, { contentType: string; fileName: string }> = {
  webm: { contentType: "audio/webm", fileName: "answer.webm" },
  ogg: { contentType: "audio/ogg", fileName: "answer.ogg" },
  mp4: { contentType: "audio/mp4", fileName: "answer.m4a" },
};

const startsWith = (bytes: Uint8Array, at: number, signature: number[]) =>
  bytes.length >= at + signature.length && signature.every((b, i) => bytes[at + i] === b);

/**
 * Decides what a recording is from its first bytes, never from the type or name the client sent:
 * webm (EBML header), ogg (`OggS`) and mp4 (`ftyp` at byte 4, which is what Safari records).
 */
export function sniffAudio(bytes: Uint8Array): SniffedAudio | null {
  let container: AudioContainer | null = null;
  if (startsWith(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3])) container = "webm";
  else if (startsWith(bytes, 0, [0x4f, 0x67, 0x67, 0x53])) container = "ogg";
  else if (startsWith(bytes, 4, [0x66, 0x74, 0x79, 0x70])) container = "mp4";
  return container ? { container, ...CONTAINERS[container] } : null;
}

/** A recording length from the client: a positive finite number of seconds, at most the cap. */
export function parseSeconds(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,4}(\.\d{1,3})?$/.test(value)) return null;
  const seconds = Number(value);
  return seconds > 0 && seconds <= AUDIO_LIMITS.maxAnswerSeconds ? seconds : null;
}

/** Text with no letter or digit in it (Whisper hears silence as a dot) is not an answer. */
export const hasSpeech = (text: string) => /[\p{L}\p{N}]/u.test(text);

/**
 * Reads a request body into memory, refusing it the moment it passes `max` bytes, so a body that
 * lies about (or hides) its length never fills memory. Returns null when it is too big.
 */
export async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  max: number,
): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
