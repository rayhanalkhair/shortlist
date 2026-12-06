import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AUDIO_LIMITS, AUDIO_MODELS } from "../../src/config/ai.ts";
import { silentWav } from "../../src/lib/ai/adapters/fake.ts";
import { buildClient } from "../../src/lib/ai/client.ts";
import { readAudioUsage, reserveAudioWithQuota } from "../../src/lib/ai/quota.ts";
import {
  ProviderError,
  type ProviderAdapter,
  type TranscribeProviderRequest,
} from "../../src/lib/ai/types.ts";
import { aiCalls, user } from "../../src/lib/db/schema/index.ts";
import type { TestDbHandle } from "../db/harness.ts";

const WEBM = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);

function adapterWith(parts: Partial<ProviderAdapter>): ProviderAdapter {
  return { name: "fake", complete: () => Promise.reject(new Error("no text call")), ...parts };
}

/** Audio guard and client behaviour against a database (PGlite always, real Postgres when set). */
export function defineAudioSuite(label: string, setup: () => Promise<TestDbHandle>, skip = false) {
  describe.skipIf(skip)(`audio guard and client (${label})`, () => {
    let handle: TestDbHandle;
    let owner: string;

    beforeAll(async () => {
      handle = await setup();
      const [row] = await handle.db
        .insert(user)
        .values({ name: "T", email: `audio${String(Date.now())}@example.test` })
        .returning({ id: user.id });
      if (!row) throw new Error("no owner");
      owner = row.id;
    }, 120_000);
    afterAll(async () => {
      await handle.close();
    });

    const rows = (feature: string) =>
      handle.db.select().from(aiCalls).where(eq(aiCalls.feature, feature));
    const clear = async () => {
      await handle.db.delete(aiCalls);
    };
    const request = (clientSeconds = 7) => ({
      ownerId: owner,
      targetId: crypto.randomUUID(),
      audio: WEBM,
      container: "webm" as const,
      clientSeconds,
    });

    it("blocks a reservation at the day cap and records a blocked row", async () => {
      await clear();
      const at = new Date(Date.UTC(2031, 0, 5, 10, 0, 0));
      await handle.db.insert(aiCalls).values({
        ownerId: owner,
        feature: "stt",
        provider: "groq",
        model: AUDIO_MODELS.stt,
        promptVersion: "stt-v1",
        estTokens: 0,
        audioSeconds: AUDIO_LIMITS.stt.secondsPerDay - 10,
        status: "ok",
        // Earlier in the day, outside the hour window.
        createdAt: new Date(at.getTime() - 3 * 3_600_000),
      });
      const args = {
        ownerId: owner,
        feature: "stt" as const,
        targetId: crypto.randomUUID(),
        provider: "groq",
        model: AUDIO_MODELS.stt,
        promptVersion: "stt-v1",
        estTokens: 0,
        audioSeconds: 11,
      };
      const blocked = await reserveAudioWithQuota(handle.db, args, at);
      expect(blocked).toMatchObject({ ok: false, error: { code: "limit" } });
      const ok = await reserveAudioWithQuota(handle.db, { ...args, audioSeconds: 10 }, at);
      expect(ok.ok).toBe(true);
      const all = await rows("stt");
      expect(all.map((r) => r.status).sort()).toEqual(["blocked_quota", "ok", "pending"]);
    });

    it("does not let speech use up the speech-to-text day, nor text use up either", async () => {
      await clear();
      const at = new Date(Date.UTC(2031, 0, 6, 10, 0, 0));
      await handle.db.insert(aiCalls).values({
        ownerId: owner,
        feature: "tts",
        provider: "groq",
        model: AUDIO_MODELS.tts,
        promptVersion: "tts-v1",
        estTokens: 0,
        audioSeconds: AUDIO_LIMITS.tts.secondsPerDay,
        status: "ok",
        createdAt: at,
      });
      const stt = await reserveAudioWithQuota(
        handle.db,
        {
          ownerId: owner,
          feature: "stt",
          targetId: crypto.randomUUID(),
          provider: "groq",
          model: AUDIO_MODELS.stt,
          promptVersion: "stt-v1",
          estTokens: 0,
          audioSeconds: 30,
        },
        at,
      );
      expect(stt.ok).toBe(true);
    });

    it("counts the last hour across midnight, and the day only from today", async () => {
      await clear();
      const now = new Date(Date.UTC(2031, 1, 2, 0, 10, 0));
      const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
      const row = (minutesAgo: number, seconds: number) => ({
        ownerId: owner,
        feature: "stt",
        provider: "groq",
        model: AUDIO_MODELS.stt,
        promptVersion: "stt-v1",
        estTokens: 0,
        audioSeconds: seconds,
        status: "ok" as const,
        createdAt: at(minutesAgo),
      });
      // 20 minutes ago is 23:50 yesterday; 90 minutes ago is outside the hour; 5 minutes ago is today.
      await handle.db.insert(aiCalls).values([row(20, 100), row(90, 1000), row(5, 10)]);
      const usage = await readAudioUsage(handle.db, AUDIO_MODELS.stt, now);
      expect(usage).toEqual({ daySeconds: 10, hourSeconds: 110, dayCalls: 1, minuteCalls: 0 });
      // The minute reaches back over midnight too.
      await handle.db.insert(aiCalls).values(row(0.5, 3));
      expect((await readAudioUsage(handle.db, AUDIO_MODELS.stt, now)).minuteCalls).toBe(1);
      await clear();
    });

    it("refuses a recording far larger than its claimed length, before reserving or calling", async () => {
      await clear();
      let called = false;
      const client = buildClient(
        adapterWith({
          transcribe: () => {
            called = true;
            return Promise.resolve({ text: "x", seconds: 1 });
          },
        }),
        handle.db,
      );
      const big = new Uint8Array(AUDIO_LIMITS.maxUploadBytes);
      big.set(WEBM);
      const result = await client.transcribe({ ...request(1), audio: big });
      expect(result).toMatchObject({ ok: false, error: { code: "validation" } });
      expect(called).toBe(false);
      expect(await rows("stt")).toHaveLength(0);
    });

    it("counts the most an answer may be when Whisper reports no length", async () => {
      await clear();
      const client = buildClient(
        adapterWith({ transcribe: () => Promise.resolve({ text: "I led it", seconds: null }) }),
        handle.db,
      );
      expect((await client.transcribe(request(3))).ok).toBe(true);
      const [row] = await rows("stt");
      expect(row?.audioSeconds).toBe(AUDIO_LIMITS.maxAnswerSeconds);
    });

    it("transcribes: reserves the claimed seconds, then records Whisper's measure", async () => {
      await clear();
      let seen: TranscribeProviderRequest | undefined;
      const client = buildClient(
        adapterWith({
          transcribe: (r) => {
            seen = r;
            return Promise.resolve({ text: " I led the move. ", seconds: 6.2 });
          },
        }),
        handle.db,
      );
      const result = await client.transcribe(request(7));
      expect(result).toEqual({ ok: true, data: { text: "I led the move.", seconds: 6.2 } });
      expect(seen).toMatchObject({
        model: AUDIO_MODELS.stt,
        fileName: "answer.webm",
        contentType: "audio/webm",
      });
      const [row] = await rows("stt");
      expect(row).toMatchObject({ status: "ok", audioSeconds: 7, estTokens: 0 });
    });

    it("refuses what is not audio before any call or row", async () => {
      await clear();
      let called = false;
      const client = buildClient(
        adapterWith({
          transcribe: () => {
            called = true;
            return Promise.resolve({ text: "x", seconds: 1 });
          },
        }),
        handle.db,
      );
      const bad = await client.transcribe({
        ...request(),
        audio: new TextEncoder().encode("%PDF-1.7"),
      });
      expect(bad).toMatchObject({ ok: false, error: { code: "validation" } });
      // The container the route sniffed must be the one the client sees.
      const mismatch = await client.transcribe({ ...request(), container: "ogg" });
      expect(mismatch).toMatchObject({ ok: false, error: { code: "validation" } });
      expect(called).toBe(false);
      expect(await rows("stt")).toHaveLength(0);
    });

    it("refuses a recording Whisper measures over the cap, however short the client said", async () => {
      await clear();
      const client = buildClient(
        adapterWith({
          transcribe: () => Promise.resolve({ text: "long", seconds: 121 }),
        }),
        handle.db,
      );
      const result = await client.transcribe(request(5));
      expect(result).toMatchObject({ ok: false, error: { code: "validation" } });
      const [row] = await rows("stt");
      // The measured length is what counts against the quota.
      expect(row).toMatchObject({ status: "ok", audioSeconds: 121 });
    });

    it("treats a dot as silence", async () => {
      await clear();
      const client = buildClient(
        adapterWith({ transcribe: () => Promise.resolve({ text: " .", seconds: 2 }) }),
        handle.db,
      );
      expect(await client.transcribe(request(2))).toMatchObject({
        ok: false,
        error: { code: "validation" },
      });
    });

    it("maps a provider failure and a 429, and leaves no row pending", async () => {
      await clear();
      const down = buildClient(
        adapterWith({
          transcribe: () => Promise.reject(new ProviderError("upstream", "http_500", "x")),
        }),
        handle.db,
      );
      expect(await down.transcribe(request())).toMatchObject({
        ok: false,
        error: { code: "upstream" },
      });
      const slow = buildClient(
        adapterWith({
          transcribe: () => Promise.reject(new ProviderError("rate_limited", "http_429", "x", 3)),
        }),
        handle.db,
      );
      expect(await slow.transcribe(request())).toMatchObject({
        ok: false,
        error: { code: "limit" },
      });
      const all = await rows("stt");
      expect(all.map((r) => r.status).sort()).toEqual(["rate_limited", "upstream_error"]);
    });

    it("finishes the row, then rethrows, when the adapter has a bug", async () => {
      await clear();
      const client = buildClient(
        adapterWith({ transcribe: () => Promise.reject(new Error("boom")) }),
        handle.db,
      );
      await expect(client.transcribe(request())).rejects.toThrow("boom");
      expect((await rows("stt")).map((r) => r.status)).toEqual(["upstream_error"]);
    });

    it("answers 'voice is unavailable' when the adapter cannot do audio", async () => {
      await clear();
      const client = buildClient(adapterWith({}), handle.db);
      expect(await client.transcribe(request())).toMatchObject({
        ok: false,
        error: { code: "upstream" },
      });
      expect(
        await client.speak({ ownerId: owner, targetId: crypto.randomUUID(), text: "Hello?" }),
      ).toMatchObject({ ok: false, error: { code: "upstream" } });
      expect(await rows("stt")).toHaveLength(0);
    });

    it("refuses a second transcription for the same session while one is pending", async () => {
      await clear();
      let release!: () => void;
      const gate = new Promise<void>((r) => {
        release = r;
      });
      const client = buildClient(
        adapterWith({
          transcribe: async () => {
            await gate;
            return { text: "ok then", seconds: 1 };
          },
        }),
        handle.db,
      );
      const session = crypto.randomUUID();
      const first = client.transcribe({ ...request(), targetId: session });
      await new Promise((r) => setTimeout(r, 200));
      const second = await client.transcribe({ ...request(), targetId: session });
      expect(second).toMatchObject({ ok: false, error: { code: "conflict" } });
      release();
      expect((await first).ok).toBe(true);
    });

    it("speaks a short question and records an estimate", async () => {
      await clear();
      const text = "Tell me about a time you improved a slow page.";
      let spoken = "";
      const client = buildClient(
        adapterWith({
          speak: (r) => {
            spoken = r.text;
            return Promise.resolve({
              body: new Blob([new Uint8Array(silentWav())]).stream(),
              contentType: "audio/wav",
            });
          },
        }),
        handle.db,
      );
      const result = await client.speak({ ownerId: owner, targetId: crypto.randomUUID(), text });
      expect(result.ok && result.data.contentType).toBe("audio/wav");
      expect(spoken).toBe(text);
      const [row] = await rows("tts");
      expect(row).toMatchObject({
        status: "ok",
        model: AUDIO_MODELS.tts,
        audioSeconds: Math.ceil(text.length / AUDIO_LIMITS.tts.charsPerSecond),
      });
    });

    it("does not speak text longer than the limit or empty text, and calls nothing", async () => {
      await clear();
      let called = false;
      const client = buildClient(
        adapterWith({
          speak: () => {
            called = true;
            return Promise.reject(new Error("must not run"));
          },
        }),
        handle.db,
      );
      const long = "x".repeat(AUDIO_LIMITS.tts.maxInputChars + 1);
      for (const text of [long, "   "]) {
        expect(
          await client.speak({ ownerId: owner, targetId: crypto.randomUUID(), text }),
        ).toMatchObject({ ok: false, error: { code: "validation" } });
      }
      expect(called).toBe(false);
      expect(await rows("tts")).toHaveLength(0);
    });

    it("maps a speech failure to a result and closes the row", async () => {
      await clear();
      const client = buildClient(
        adapterWith({
          speak: () => Promise.reject(new ProviderError("upstream", "http_400", "x")),
        }),
        handle.db,
      );
      const result = await client.speak({
        ownerId: owner,
        targetId: crypto.randomUUID(),
        text: "Why us?",
      });
      expect(result).toMatchObject({ ok: false, error: { code: "upstream" } });
      expect((await rows("tts")).map((r) => r.status)).toEqual(["upstream_error"]);
    });
  });
}
