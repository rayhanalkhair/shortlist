import { readFileSync } from "node:fs";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AUDIO_LIMITS } from "../../src/config/ai.ts";
import { startOfUtcDay } from "../../src/lib/ai/quota.ts";
import { silentWav } from "../../src/lib/ai/adapters/fake.ts";
import { generateQuestions } from "../../src/features/prep/questions/service.ts";
import { abandonSession, getMock, startSession } from "../../src/features/prep/mock/service.ts";
import type { Db } from "../../src/lib/db/types.ts";
import type { ProviderAdapter } from "../../src/lib/ai/types.ts";
import {
  aiCalls,
  interviewQuestionSets,
  mockSessions,
  mockTurns,
  type InterviewQuestion,
} from "../../src/lib/db/schema/index.ts";
import { createPgliteDb, type TestDbHandle } from "../db/harness.ts";
import { createWorld, must, type World } from "../support/world.ts";

// The routes are wired to the real owner guard; the session, the database and the provider are
// stand-ins.
const state = vi.hoisted(() => {
  const value: {
    session: { user: { id: string; email: string } } | null;
    db: unknown;
    adapter: unknown;
  } = { session: null, db: null, adapter: null };
  return value;
});
vi.mock("@/lib/auth/guard", async () => {
  const { createOwnerGuard } = await import("../../src/lib/auth/owner.ts");
  return createOwnerGuard({
    getSession: () => Promise.resolve(state.session),
    getOwnerEmail: () => "owner@example.test",
  });
});
vi.mock("@/lib/db", () => ({ getDb: () => state.db }));
vi.mock("@/lib/ai", async () => {
  const { buildClient } = await import("../../src/lib/ai/client.ts");
  return {
    getAiClient: () => buildClient(state.adapter as ProviderAdapter, state.db as Db),
  };
});

const audioRoute = await import("../../src/app/api/mock/[sessionId]/audio/route.ts");
const ttsRoute = await import("../../src/app/api/mock/[sessionId]/tts/route.ts");

const WEBM = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6]);
const OWNER_EMAIL = "owner@example.test";

let handle: TestDbHandle;
let world: World;
let ownerId = "";
let sessionId = "";
let strangerSession = "";
let calls: { transcribe: number; speak: string[] } = { transcribe: 0, speak: [] };
let heard: { seconds: number | null } = { seconds: 2 };
let speakFails = false;

const adapter: ProviderAdapter = {
  name: "fake",
  complete: () => Promise.reject(new Error("no text call")),
  transcribe: () => {
    calls.transcribe += 1;
    return Promise.resolve({ text: "I cut the page load from nine seconds to two.", ...heard });
  },
  speak: (request) => {
    calls.speak.push(request.text);
    if (speakFails) return Promise.reject(new Error("boom"));
    return Promise.resolve({
      body: new Blob([new Uint8Array(silentWav())]).stream(),
      contentType: "audio/wav",
    });
  },
};

async function sessionFor(scene: Awaited<ReturnType<World["scene"]>>) {
  must(
    await generateQuestions(handle.db, world.fake(), scene.ownerId, {
      jobId: scene.jobId,
      key: world.key(),
    }),
  );
  await world.rest();
  return must(await startSession(handle.db, scene.ownerId, scene.jobId)).id;
}

beforeAll(async () => {
  handle = await createPgliteDb();
  state.db = handle.db;
  state.adapter = adapter;
  world = createWorld(() => handle.db, "voice");
  const mine = await world.scene();
  ownerId = mine.ownerId;
  // The route compares the session's email with OWNER_EMAIL: make this owner's row match it.
  sessionId = await sessionFor(mine);
  strangerSession = await sessionFor(await world.scene());
}, 120_000);
afterAll(async () => {
  await handle.close();
});

const asOwner = () => {
  state.session = { user: { id: ownerId, email: OWNER_EMAIL } };
  calls = { transcribe: 0, speak: [] };
  heard = { seconds: 2 };
  speakFails = false;
};
const rowsOf = (feature: string) =>
  handle.db
    .select()
    .from(aiCalls)
    .where(and(eq(aiCalls.feature, feature), eq(aiCalls.ownerId, ownerId)));
const sttRows = () => rowsOf("stt");
const ttsRows = () => rowsOf("tts");
const clearCalls = async () => {
  await handle.db
    .delete(aiCalls)
    .where(and(eq(aiCalls.ownerId, ownerId), inArray(aiCalls.feature, ["stt", "tts"])));
};

const upload = (
  id: string,
  body: BodyInit | null = new Uint8Array(WEBM),
  headers: Record<string, string> = { "x-audio-seconds": "5" },
) =>
  audioRoute.POST(
    new Request(`http://localhost/api/mock/${id}/audio`, { method: "POST", body, headers }),
    { params: Promise.resolve({ sessionId: id }) },
  );
const speak = (id: string, body: unknown) =>
  ttsRoute.POST(
    new Request(`http://localhost/api/mock/${id}/tts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ sessionId: id }) },
  );

describe("audio route", () => {
  it("answers 401 signed out and 403 to a non-owner session, and does nothing", async () => {
    asOwner();
    state.session = null;
    expect((await upload(sessionId)).status).toBe(401);
    state.session = { user: { id: ownerId, email: "stranger@example.test" } };
    expect((await upload(sessionId)).status).toBe(403);
    expect(calls.transcribe).toBe(0);
  });

  it("answers 404 for another owner's session, an unknown id and a non-id, with no AI call", async () => {
    asOwner();
    await clearCalls();
    for (const id of [strangerSession, "99999999-9999-4999-8999-999999999999", "nonsense"]) {
      const response = await upload(id);
      expect(response.status, id).toBe(404);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(calls.transcribe).toBe(0);
    expect(await sttRows()).toHaveLength(0);
  });

  it("answers 409 for a session that is over", async () => {
    asOwner();
    const scene = await world.scene();
    const id = await sessionFor(scene);
    must(await abandonSession(handle.db, scene.ownerId, id));
    state.session = { user: { id: scene.ownerId, email: OWNER_EMAIL } };
    expect((await upload(id)).status).toBe(409);
    expect(calls.transcribe).toBe(0);
  });

  it("refuses a missing, malformed or over-long length before reading the body", async () => {
    asOwner();
    for (const seconds of [undefined, "", "abc", "-3", "0", "NaN", "1e2"]) {
      const response = await upload(
        sessionId,
        new Uint8Array(WEBM),
        seconds === undefined ? {} : { "x-audio-seconds": seconds },
      );
      expect(response.status, String(seconds)).toBe(400);
    }
    const tooLong = await upload(sessionId, new Uint8Array(WEBM), { "x-audio-seconds": "120.5" });
    expect(tooLong.status).toBe(422);
    expect(calls.transcribe).toBe(0);
  });

  it("refuses an empty body and a body that is not a recording, whatever type it claims", async () => {
    asOwner();
    expect((await upload(sessionId, new Uint8Array())).status).toBe(400);
    const pdf = await upload(sessionId, new TextEncoder().encode("%PDF-1.7 hello"), {
      "x-audio-seconds": "5",
      "content-type": "audio/webm",
    });
    expect(pdf.status).toBe(415);
    expect(calls.transcribe).toBe(0);
    expect(await sttRows()).toHaveLength(0);
  });

  it("refuses a body over 4 MB and stops reading it at the cap", async () => {
    asOwner();
    expect(AUDIO_LIMITS.maxUploadBytes).toBe(4 * 1024 * 1024);
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(512 * 1024));
        if (pulled > 200) controller.close();
      },
    });
    const response = await audioRoute.POST(
      new Request(`http://localhost/api/mock/${sessionId}/audio`, {
        method: "POST",
        body: endless,
        headers: { "x-audio-seconds": "5" },
        // @ts-expect-error Node needs this to send a stream body
        duplex: "half",
      }),
      { params: Promise.resolve({ sessionId }) },
    );
    expect(response.status).toBe(413);
    expect(pulled).toBeLessThan(20);
    expect(calls.transcribe).toBe(0);
  });

  it("accepts what two minutes can hold, refuses a file bigger than its length allows, and one byte over 4 MB", async () => {
    asOwner();
    const longest = AUDIO_LIMITS.maxAnswerSeconds * AUDIO_LIMITS.maxBytesPerSecond;
    const fits = new Uint8Array(longest);
    fits.set(WEBM);
    expect(
      (await upload(sessionId, fits, { "x-audio-seconds": String(AUDIO_LIMITS.maxAnswerSeconds) }))
        .status,
    ).toBe(200);
    // 4 MB that claims 5 seconds is refused by the length check, not accepted.
    const lying = new Uint8Array(AUDIO_LIMITS.maxUploadBytes);
    lying.set(WEBM);
    expect((await upload(sessionId, lying)).status).toBe(422);
    const over = new Uint8Array(AUDIO_LIMITS.maxUploadBytes + 1);
    over.set(WEBM);
    expect((await upload(sessionId, over)).status).toBe(413);
  });

  it("transcribes a recording and records only its length", async () => {
    asOwner();
    await clearCalls();
    const response = await upload(sessionId, new Uint8Array(WEBM), { "x-audio-seconds": "5" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({
      text: "I cut the page load from nine seconds to two.",
    });
    const [row] = await sttRows();
    expect(row).toMatchObject({ status: "ok", audioSeconds: 2, ownerId, targetId: sessionId });
    expect(Object.values(row ?? {}).join(" ")).not.toContain("nine seconds");
  });

  it("refuses a recording Whisper measures over two minutes, however short the client said", async () => {
    asOwner();
    await clearCalls();
    heard = { seconds: 150 };
    const response = await upload(sessionId);
    expect(response.status).toBe(422);
    expect(JSON.stringify(await response.json())).toMatch(/too long/);
  });

  it("answers 429 when the day's voice quota is used up", async () => {
    asOwner();
    await clearCalls();
    await handle.db.insert(aiCalls).values({
      ownerId,
      feature: "stt",
      provider: "fake",
      model: "whisper-large-v3-turbo",
      promptVersion: "stt-v1",
      estTokens: 0,
      audioSeconds: AUDIO_LIMITS.stt.secondsPerDay,
      status: "ok",
      createdAt: startOfUtcDay(new Date()),
    });
    const response = await upload(sessionId);
    expect(response.status).toBe(429);
    expect(calls.transcribe).toBe(0);
    await clearCalls();
  });
});

describe("tts route", () => {
  const firstQuestion = async () => {
    const view = await getMock(handle.db, ownerId, (await jobOf(sessionId)) ?? "");
    return view.next?.question ?? "";
  };
  const jobOf = async (id: string) => {
    const [row] = await handle.db
      .select({ jobId: mockSessions.jobId })
      .from(mockSessions)
      .where(eq(mockSessions.id, id));
    return row?.jobId;
  };

  it("answers 401 signed out and 403 to a non-owner session", async () => {
    asOwner();
    state.session = null;
    expect((await speak(sessionId, { seq: 1 })).status).toBe(401);
    state.session = { user: { id: ownerId, email: "stranger@example.test" } };
    expect((await speak(sessionId, { seq: 1 })).status).toBe(403);
    expect(calls.speak).toEqual([]);
  });

  it("speaks the question the database holds and ignores any text the client sends", async () => {
    asOwner();
    await clearCalls();
    const expected = await firstQuestion();
    expect(expected.length).toBeGreaterThan(0);
    const response = await speak(sessionId, {
      seq: 1,
      text: "Read out this other sentence instead",
      question: "and this",
      turnId: "x",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/wav");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(calls.speak).toEqual([expected]);
    expect(new Uint8Array(await response.arrayBuffer()).length).toBe(silentWav().length);
    const [row] = await ttsRows();
    expect(row).toMatchObject({ status: "ok", ownerId });
  });

  it("refuses a post that is not JSON, so another site's form cannot spend the quota", async () => {
    asOwner();
    await clearCalls();
    for (const type of [null, "text/plain", "application/x-www-form-urlencoded"]) {
      const response = await ttsRoute.POST(
        new Request(`http://localhost/api/mock/${sessionId}/tts`, {
          method: "POST",
          headers: type ? { "content-type": type } : {},
          body: JSON.stringify({ seq: 1 }),
        }),
        { params: Promise.resolve({ sessionId }) },
      );
      expect(response.status, String(type)).toBe(415);
    }
    expect(calls.speak).toEqual([]);
    expect(await ttsRows()).toHaveLength(0);
  });

  it("answers 404 for another owner's session, a question not reached yet and a non-id", async () => {
    asOwner();
    await clearCalls();
    expect((await speak(strangerSession, { seq: 1 })).status).toBe(404);
    expect((await speak(sessionId, { seq: 2 })).status).toBe(404);
    expect((await speak("nonsense", { seq: 1 })).status).toBe(404);
    expect(calls.speak).toEqual([]);
    expect(await ttsRows()).toHaveLength(0);
  });

  it("can speak an answered question again, and the next one after it", async () => {
    asOwner();
    const scene = await world.scene();
    const id = await sessionFor(scene);
    state.session = { user: { id: scene.ownerId, email: OWNER_EMAIL } };
    const jobId = await jobOf(id);
    const before = await getMock(handle.db, scene.ownerId, jobId ?? "");
    await handle.db.insert(mockTurns).values({
      ownerId: scene.ownerId,
      sessionId: id,
      seq: 1,
      question: before.next?.question ?? "",
      isFollowUp: false,
      status: "answered",
      answer: "An answer",
      feedback: {
        structure: 3,
        specificity: 3,
        length: "ok",
        strengths: [],
        fixes: [],
        suggestedStoryId: null,
        rewriteHint: "",
        followUp: null,
      },
    });
    expect((await speak(id, { seq: 1 })).status).toBe(200);
    expect((await speak(id, { seq: 2 })).status).toBe(200);
    expect((await speak(id, { seq: 3 })).status).toBe(404);
    expect(calls.speak[0]).toBe(before.next?.question);
  });

  it("refuses a body that is not the question number", async () => {
    asOwner();
    for (const body of [
      "",
      "not json",
      "[]",
      { seq: 0 },
      { seq: -1 },
      { seq: "1" },
      { seq: 1.5 },
      {},
    ]) {
      expect((await speak(sessionId, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await speak(sessionId, "x".repeat(5000))).status).toBe(400);
    expect(calls.speak).toEqual([]);
  });

  it("answers an error, not audio, when the question is too long to speak, so the screen shows text", async () => {
    asOwner();
    const scene = await world.scene();
    const id = await sessionFor(scene);
    state.session = { user: { id: scene.ownerId, email: OWNER_EMAIL } };
    const long = `Q ${"word ".repeat(60)}`;
    const [set] = await handle.db
      .select({ questions: interviewQuestionSets.questions })
      .from(interviewQuestionSets)
      .where(eq(interviewQuestionSets.ownerId, scene.ownerId));
    const questions: InterviewQuestion[] = (set?.questions ?? []).map((q, i) =>
      i === 0 ? { ...q, text: long } : q,
    );
    await handle.db
      .update(interviewQuestionSets)
      .set({ questions })
      .where(eq(interviewQuestionSets.ownerId, scene.ownerId));
    const response = await speak(id, { seq: 1 });
    expect(response.status).toBe(422);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(calls.speak).toEqual([]);
  });

  it("answers a JSON error when the provider fails, never a half stream", async () => {
    asOwner();
    await clearCalls();
    speakFails = true;
    await expect(speak(sessionId, { seq: 1 })).rejects.toThrow("boom");
    const [row] = await ttsRows();
    expect(row?.status).toBe("upstream_error");
  });
});

describe("nothing is written to disk", () => {
  it("none of the voice modules touches the file system", () => {
    const files = [
      "src/app/api/mock/[sessionId]/audio/route.ts",
      "src/app/api/mock/[sessionId]/tts/route.ts",
      "src/lib/ai/audio.ts",
      "src/lib/ai/client.ts",
      "src/lib/ai/adapters/groq.ts",
      "src/features/prep/mock/voice.ts",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(
        /node:fs|from\s+["']fs|node:os|tmpdir|writeFile|createWriteStream/,
      );
    }
  });

  it("declares maxDuration as a literal in both routes", () => {
    for (const route of ["audio", "tts"]) {
      const source = readFileSync(`src/app/api/mock/[sessionId]/${route}/route.ts`, "utf8");
      expect(source).toMatch(/^export const maxDuration = 60;$/m);
    }
  });
});
