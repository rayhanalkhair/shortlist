import { eq } from "drizzle-orm";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { coverLetters, jobs, user } from "../../src/lib/db/schema/index.ts";
import { createPgliteDb, type TestDbHandle } from "../db/harness.ts";

// The route is wired to the real owner guard; only the session and the database are stand-ins.
const world = vi.hoisted(() => {
  const state: { session: { user: { id: string; email: string } } | null; db: unknown } = {
    session: null,
    db: null,
  };
  return state;
});
vi.mock("@/lib/auth/guard", async () => {
  const { createOwnerGuard } = await import("../../src/lib/auth/owner.ts");
  return createOwnerGuard({
    getSession: () => Promise.resolve(world.session),
    getOwnerEmail: () => "owner@example.test",
  });
});
vi.mock("@/lib/db", () => ({ getDb: () => world.db }));

const { GET } = await import("../../src/app/api/cover-letters/[id]/pdf/route.ts");

const doc = {
  header: {
    fullName: "Ana Putri",
    email: "ana@example.test",
    phone: "+62 812 0000",
    location: "Jakarta",
    links: [{ label: "GitHub", url: "https://github.com/example" }],
  },
  greeting: "Dear Hiring Team,",
  paragraphs: [
    { text: "I am applying for the Frontend Engineer role.", sourceIds: [] },
    { text: "I moved a design system → React for Łódź.", sourceIds: [] },
  ],
  closing: "Thank you for your time. Sincerely,",
};

let handle: TestDbHandle;
let ownerId = "";
let draftId = "";
let frozenId = "";
let pendingId = "";
let strangerLetterId = "";

beforeAll(async () => {
  handle = await createPgliteDb();
  world.db = handle.db;
  const owners = await handle.db
    .insert(user)
    .values([
      { name: "O", email: "owner@example.test" },
      { name: "S", email: "stranger@example.test" },
    ])
    .returning({ id: user.id });
  ownerId = owners[0]?.id ?? "";
  const make = async (owner: string, version: number, content: unknown) => {
    const [job] = await handle.db
      .insert(jobs)
      .values({
        ownerId: owner,
        rawText: "post",
        contentHash: `hash-${owner}-${String(version)}`,
        title: "Frontend Engineer",
        workMode: "unknown",
        language: "en",
        mustHaves: [],
        niceToHaves: [],
        responsibilities: [],
        redFlags: [],
        quality: "ok",
      })
      .returning({ id: jobs.id });
    const [row] = await handle.db
      .insert(coverLetters)
      .values({ ownerId: owner, jobId: job?.id ?? "", version, content })
      .returning({ id: coverLetters.id });
    return row?.id ?? "";
  };
  draftId = await make(ownerId, 1, doc);
  frozenId = await make(ownerId, 2, doc);
  pendingId = await make(ownerId, 3, { pending: true });
  strangerLetterId = await make(owners[1]?.id ?? "", 4, doc);
  await handle.db
    .update(coverLetters)
    .set({ status: "frozen", frozenAt: new Date() })
    .where(eq(coverLetters.id, frozenId));
}, 120_000);
afterAll(async () => {
  await handle.close();
});

const asOwner = () => {
  world.session = { user: { id: ownerId, email: "owner@example.test" } };
};
const get = (id: string) =>
  GET(new Request(`http://localhost/api/cover-letters/${id}/pdf`), {
    params: Promise.resolve({ id }),
  });
const textOf = async (response: Response) => {
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
  return text;
};

describe("cover letter PDF route", () => {
  it("answers 401 signed out and 403 to a non-owner session", async () => {
    world.session = null;
    expect((await get(frozenId)).status).toBe(401);
    world.session = { user: { id: ownerId, email: "stranger@example.test" } };
    expect((await get(frozenId)).status).toBe(403);
  });

  it("answers 404 for another owner's letter, an unknown id, a non-id and an unfinished draft", async () => {
    asOwner();
    for (const id of [
      strangerLetterId,
      "99999999-9999-4999-8999-999999999999",
      "nonsense",
      pendingId,
    ]) {
      const response = await get(id);
      expect(response.status, id).toBe(404);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
  });

  it("renders a frozen letter as a private download with its text readable", async () => {
    asOwner();
    const response = await get(frozenId);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="cover-letter-ana-putri-v2.pdf"',
    );
    const text = await textOf(response);
    for (const part of [
      "Dear Hiring Team,",
      "ana@example.test",
      "https://github.com/example",
      "Frontend Engineer role",
      "-> React",
      "Lódz",
      "Sincerely,",
      "Ana Putri",
    ]) {
      expect(text, part).toContain(part);
    }
    expect(text).not.toContain("DRAFT");
  });

  it("watermarks a draft", async () => {
    asOwner();
    expect(await textOf(await get(draftId))).toContain("DRAFT");
  });
});
