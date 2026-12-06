/**
 * Manual live check for Groq audio: one Orpheus speech call, then that audio through Whisper.
 * Run by hand with a key: `pnpm smoke:audio` (reads GROQ_API_KEY from the environment or .env.local).
 * Never run in CI or tests. Sends only an invented sentence. Prints status, sizes, durations and
 * the rate-limit headers, never the key or the audio.
 */
export {};

const BASE = "https://api.groq.com/openai/v1";
const TTS_MODEL = process.env.SMOKE_TTS_MODEL ?? "canopylabs/orpheus-v1-english";
const STT_MODELS = ["whisper-large-v3-turbo", "whisper-large-v3"];
const SENTENCE = "Tell me about a time you improved a slow page.";

const maybeKey = process.env.GROQ_API_KEY;
if (!maybeKey) {
  console.log("GROQ_API_KEY is not set. Put it in .env.local or the environment, then rerun.");
  process.exit(2);
}
const key: string = maybeKey;

/** Only the provider's short error code is printed, never its message or body. */
function errorCode(body: string): string {
  try {
    const code = (JSON.parse(body) as { error?: { code?: unknown } }).error?.code;
    return typeof code === "string" ? code : "(no error code)";
  } catch {
    return "(unreadable body)";
  }
}

function limitHeaders(res: Response): string {
  const out: string[] = [];
  res.headers.forEach((value, name) => {
    if (/ratelimit|retry-after|audio|quota/i.test(name)) out.push(`${name}=${value}`);
  });
  return out.length > 0 ? out.join(" ") : "(no limit headers)";
}

async function speech(format: string): Promise<Uint8Array | null> {
  const res = await fetch(`${BASE}/audio/speech`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: TTS_MODEL,
      input: SENTENCE,
      voice: "diana",
      response_format: format,
    }),
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!res.ok) {
    console.log(
      `FAIL tts ${format}: HTTP ${String(res.status)} ${errorCode(new TextDecoder().decode(bytes))}`,
    );
    console.log(`  ${limitHeaders(res)}`);
    return null;
  }
  console.log(
    `PASS tts ${format}: HTTP ${String(res.status)} type=${res.headers.get("content-type") ?? "?"} bytes=${String(bytes.length)}`,
  );
  console.log(`  ${limitHeaders(res)}`);
  return bytes;
}

async function transcribe(
  model: string,
  audio: Uint8Array,
  name: string,
  type: string,
): Promise<boolean> {
  const form = new FormData();
  form.set("model", model);
  form.set("response_format", "verbose_json");
  form.set("temperature", "0");
  form.set("file", new Blob([new Uint8Array(audio)], { type }), name);
  const res = await fetch(`${BASE}/audio/transcriptions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: form,
  });
  const text = await res.text();
  if (!res.ok) {
    console.log(`FAIL stt ${model} (${name}): HTTP ${String(res.status)} ${errorCode(text)}`);
    console.log(`  ${limitHeaders(res)}`);
    return false;
  }
  const json = JSON.parse(text) as { text?: string; duration?: number };
  console.log(
    `PASS stt ${model} (${name}): duration=${String(json.duration ?? "?")}s text="${(json.text ?? "").slice(0, 80)}"`,
  );
  console.log(`  ${limitHeaders(res)}`);
  return true;
}

/** A 2 s, 16 kHz mono 440 Hz tone as WAV: invented audio, used when speech is not available. */
function tone(): Uint8Array {
  const rate = 16_000;
  const n = rate * 2;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++)
    v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), true);
  return new Uint8Array(buf);
}

let ok = true;
const spoken = await speech("wav");
if (!spoken)
  console.log("Speech is unavailable; Whisper is checked with a generated tone instead.");
const wav = spoken ?? tone();
for (const model of STT_MODELS) {
  ok = (await transcribe(model, wav, "q.wav", "audio/wav")) && ok;
}
if (!spoken) ok = false;
// Which containers Whisper accepts: try what a browser can record. Only wav is made here, so the
// other containers are checked by name-and-type only when a real recording exists (see ledger).
process.exit(ok ? 0 : 1);
