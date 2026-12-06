/** What the browser's recorder needs from this app, kept apart from React so it can be tested. */

/** Well under the server's two-minute cap, so the length Whisper measures never passes it. */
export const MAX_RECORD_MS = 110_000;
/** Opus at this rate is about 1 MB for the longest answer, far under the 4 MB upload cap. */
export const AUDIO_BITS_PER_SECOND = 32_000;
export const MIN_RECORD_SECONDS = 0.5;

const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

export function canRecord(): boolean {
  if (typeof navigator === "undefined" || typeof MediaRecorder === "undefined") return false;
  // `mediaDevices` is missing outside secure contexts, whatever the type says.
  const devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices;
  return typeof devices?.getUserMedia === "function";
}

/** The first container the browser can record that the server reads (webm, ogg or mp4). */
export const pickMimeType = (): string | undefined =>
  TYPES.find((type) => MediaRecorder.isTypeSupported(type));

export type MicFailure = "denied" | "missing" | "other";

/** Which way getUserMedia failed, from the error's name. */
export function micFailure(error: unknown): MicFailure {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "missing";
  return "other";
}

export const clock = (seconds: number) =>
  `${String(Math.floor(seconds / 60))}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
