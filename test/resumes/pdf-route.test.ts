import { eq } from "drizzle-orm";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resumeVersions, user } from "../../src/lib/db/schema/index.ts";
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

const { GET } = await import("../../src/app/api/resume-versions/[id]/pdf/route.ts");

const doc = {
  header: {
    fullName: "Ana Putri",
    headline: "Frontend Engineer",
    email: "ana@example.test",
    phone: "+62 812 0000",
    location: "Jakarta",
    links: [{ label: "GitHub", url: "https://github.com/example" }],
  },
  summary: "Engineer with a design-system background → React.",
  sections: [
    {
      kind: "experience",
      items: [
        {
          sourceItemId: "11111111-1111-4111-8111-111111111111",
          title: "Frontend Engineer",
          org: "Acme",
          location: null,
          startDate: "2021-03-01",
          endDate: null,
          isCurrent: true,
          bullets: [
            {
              text: "Built internationalisation and configuration tooling (50%) for Łódź.",
              sourceBulletIds: ["22222222-2222-4222-8222-222222222222"],
            },
          ],
        },
      ],
    },
  ],
  skills: ["TypeScript", "React"],
};

let handle: TestDbHandle;
let ownerId = "";
let draftId = "";
let frozenId = "";
let pendingId = "";
let strangerVersionId = "";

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
    const [row] = await handle.db
      .insert(resumeVersions)
      .values({ ownerId: owner, version, content })
      .returning({ id: resumeVersions.id });
    return row?.id ?? "";
  };
  draftId = await make(ownerId, 1, doc);
  frozenId = await make(ownerId, 2, doc);
  pendingId = await make(ownerId, 3, { pending: true });
  strangerVersionId = await make(owners[1]?.id ?? "", 1, doc);
  await handle.db
    .update(resumeVersions)
    .set({ status: "frozen", frozenAt: new Date() })
    .where(eq(resumeVersions.id, frozenId));
}, 120_000);
afterAll(async () => {
  await handle.close();
});

const asOwner = () => {
  world.session = { user: { id: ownerId, email: "owner@example.test" } };
};
const get = (id: string) =>
  GET(new Request(`http://localhost/api/resume-versions/${id}/pdf`), {
    params: Promise.resolve({ id }),
  });
const textOf = async (response: Response) => {
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
  return text;
};

describe("resume PDF route", () => {
  it("answers 401 signed out and 403 to a non-owner session", async () => {
    world.session = null;
    expect((await get(frozenId)).status).toBe(401);
    world.session = { user: { id: ownerId, email: "stranger@example.test" } };
    expect((await get(frozenId)).status).toBe(403);
  });

  it("answers 404 for another owner's version, an unknown id, a non-id and an unfinished draft", async () => {
    asOwner();
    for (const id of [
      strangerVersionId,
      "99999999-9999-4999-8999-999999999999",
      "nonsense",
      pendingId,
    ]) {
      const response = await get(id);
      expect(response.status, id).toBe(404);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
  });

  it("renders a frozen version as a private download with its text readable", async () => {
    asOwner();
    const response = await get(frozenId);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="resume-ana-putri-v2.pdf"',
    );
    const text = await textOf(response);
    for (const part of [
      "Ana Putri",
      "ana@example.test",
      "https://github.com/example",
      "Experience",
      "Mar 2021 - Present",
      "internationalisation and configuration",
      "(50%)",
      "TypeScript, React",
      // Standard fonts cover Western Latin only: the rest is spelled out, never garbled.
      "-> React",
      "Lódz",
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
