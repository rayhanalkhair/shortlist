import { beforeEach, describe, expect, it, vi } from "vitest";

interface State {
  env: { CRON_SECRET: string | undefined; OWNER_EMAIL: string };
  owners: { id: string }[];
  asked: string[];
  runs: string[];
  result: unknown;
}
const state = vi.hoisted((): State => ({
  env: { CRON_SECRET: undefined, OWNER_EMAIL: "Owner@Example.test" },
  owners: [{ id: "owner-1" }],
  asked: [],
  runs: [],
  result: null,
}));

vi.mock("@/lib/env", () => ({ env: state.env }));
vi.mock("@/features/intake/run-app", () => ({
  findOwnerId: (email: string) => {
    state.asked.push(email);
    return Promise.resolve(state.owners[0]?.id ?? null);
  },
  runIntakeFor: (ownerId: string) => {
    state.runs.push(ownerId);
    return Promise.resolve(state.result);
  },
}));

const { GET } = await import("../../src/app/api/cron/intake/route.ts");

const SECRET = "cron-test-secret-0123456789";
const call = (authorization?: string) =>
  GET(
    new Request("https://app.example.test/api/cron/intake", {
      headers: authorization === undefined ? {} : { authorization },
    }),
  );

describe("GET /api/cron/intake", () => {
  beforeEach(() => {
    state.env.CRON_SECRET = SECRET;
    state.owners = [{ id: "owner-1" }];
    state.asked = [];
    state.runs = [];
    state.result = { ok: true, data: { status: "done", added: 3, failed: [] } };
  });

  it("answers 401 to a missing or wrong secret and does nothing", async () => {
    for (const header of [
      undefined,
      "",
      "Bearer ",
      "Bearer wrong",
      SECRET,
      `bearer ${SECRET}`,
      `Bearer ${SECRET}x`,
      `Bearer ${SECRET.slice(0, -1)}`,
      "Bearer undefined",
    ]) {
      const response = await call(header);
      expect(response.status, String(header)).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(state.asked).toEqual([]);
    expect(state.runs).toEqual([]);
  });

  it("answers 401 to everything while no secret is set", async () => {
    state.env.CRON_SECRET = undefined;
    for (const header of [undefined, "Bearer ", "Bearer undefined", `Bearer ${SECRET}`]) {
      expect((await call(header)).status).toBe(401);
    }
    expect(state.runs).toEqual([]);
  });

  it("runs for the configured owner and answers with counts only", async () => {
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "done", added: 3, failed: 0 });
    expect(state.asked).toEqual(["Owner@Example.test"]);
    expect(state.runs).toEqual(["owner-1"]);
  });

  it("says when a run is already going, and when there is no owner account", async () => {
    state.result = { ok: false, error: { code: "conflict", message: "busy" } };
    expect((await call(`Bearer ${SECRET}`)).status).toBe(409);
    state.owners = [];
    expect((await call(`Bearer ${SECRET}`)).status).toBe(503);
  });
});
