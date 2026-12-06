import { describe, expect, it } from "vitest";
import { AUDIO_LIMITS } from "../../src/config/ai.ts";
import { hasSpeech, parseSeconds, sniffAudio } from "../../src/lib/ai/audio.ts";
import { evaluateAudioQuota } from "../../src/lib/ai/quota.ts";

const NOW = new Date("2026-12-06T10:30:00.000Z");
const EMPTY = { daySeconds: 0, hourSeconds: 0, dayCalls: 0, minuteCalls: 0 };
const bytes = (...b: number[]) => Uint8Array.from([...b, 0, 0, 0, 0, 0, 0, 0, 0]);

describe("sniffAudio", () => {
  it("reads webm, ogg and mp4 from the first bytes", () => {
    expect(sniffAudio(bytes(0x1a, 0x45, 0xdf, 0xa3))?.container).toBe("webm");
    expect(sniffAudio(bytes(0x4f, 0x67, 0x67, 0x53))?.container).toBe("ogg");
    expect(sniffAudio(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70))?.container).toBe("mp4");
  });

  it("refuses everything else, whatever the client called it", () => {
    expect(sniffAudio(new TextEncoder().encode("%PDF-1.7 not audio"))).toBeNull();
    expect(sniffAudio(new TextEncoder().encode("RIFF....WAVEfmt "))).toBeNull();
    expect(sniffAudio(new Uint8Array())).toBeNull();
    expect(sniffAudio(Uint8Array.from([0x1a, 0x45, 0xdf]))).toBeNull();
  });
});

describe("parseSeconds", () => {
  it("accepts a positive length up to the cap and nothing past it", () => {
    expect(parseSeconds("0.5")).toBe(0.5);
    expect(parseSeconds(String(AUDIO_LIMITS.maxAnswerSeconds))).toBe(AUDIO_LIMITS.maxAnswerSeconds);
    expect(parseSeconds("120.001")).toBeNull();
    expect(parseSeconds("0")).toBeNull();
  });

  it("refuses anything that is not a plain number string", () => {
    for (const bad of ["", "-1", "NaN", "Infinity", "1e3", "12abc", " 5", null, undefined, 5]) {
      expect(parseSeconds(bad)).toBeNull();
    }
  });
});

describe("hasSpeech", () => {
  it("treats punctuation and blanks as silence", () => {
    expect(hasSpeech(".")).toBe(false);
    expect(hasSpeech("  ... ")).toBe(false);
    expect(hasSpeech("I led it")).toBe(true);
    expect(hasSpeech("Saya memimpin")).toBe(true);
  });
});

const reason = (feature: "stt" | "tts", est: number, usage: Partial<typeof EMPTY>) => {
  const d = evaluateAudioQuota(feature, est, { ...EMPTY, ...usage }, NOW);
  return d.ok ? "ok" : d.reason;
};

describe("evaluateAudioQuota", () => {
  const L = AUDIO_LIMITS.stt;

  it("blocks a recording over the answer cap before looking at the quota", () => {
    expect(reason("stt", AUDIO_LIMITS.maxAnswerSeconds, {})).toBe("ok");
    expect(reason("stt", AUDIO_LIMITS.maxAnswerSeconds + 1, {})).toBe("audio_too_long");
  });

  it("blocks at the exact day boundary and says it resets at 07:00 WIB", () => {
    expect(reason("stt", 60, { daySeconds: L.secondsPerDay - 60 })).toBe("ok");
    expect(reason("stt", 60, { daySeconds: L.secondsPerDay - 59 })).toBe("audio_day_seconds");
    const d = evaluateAudioQuota("stt", 60, { ...EMPTY, daySeconds: L.secondsPerDay }, NOW);
    expect(d).toMatchObject({ ok: false, resetsAt: new Date("2026-12-07T00:00:00.000Z") });
    expect(d.ok ? "" : d.message).toMatch(/07:00 WIB/);
  });

  it("blocks the day's request count, the hour's seconds and the minute's requests", () => {
    expect(reason("stt", 5, { dayCalls: L.requestsPerDay - 1 })).toBe("ok");
    expect(reason("stt", 5, { dayCalls: L.requestsPerDay })).toBe("audio_day_requests");
    expect(reason("stt", 60, { hourSeconds: L.secondsPerHour - 59 })).toBe("audio_hour_seconds");
    expect(reason("stt", 5, { minuteCalls: L.requestsPerMinute })).toBe("audio_minute_requests");
  });

  it("checks the day before the hour, so the message is truthful", () => {
    const d = evaluateAudioQuota(
      "stt",
      10,
      { ...EMPTY, daySeconds: L.secondsPerDay, hourSeconds: L.secondsPerHour },
      NOW,
    );
    expect(d.ok ? "" : d.reason).toBe("audio_day_seconds");
  });

  it("uses its own limits for speech", () => {
    const T = AUDIO_LIMITS.tts;
    expect(reason("tts", 5, { dayCalls: T.requestsPerDay })).toBe("audio_day_requests");
    expect(reason("tts", 5, { dayCalls: T.requestsPerDay - 1 })).toBe("ok");
  });
});
