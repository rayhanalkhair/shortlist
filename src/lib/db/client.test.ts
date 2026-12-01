import { describe, expect, it } from "vitest";
import { createDb } from "./client";

describe("createDb", () => {
  it("passes the pool size through, and leaves pg's default when none is given", async () => {
    const small = createDb("postgres://u:p@127.0.0.1:1/db", { max: 1 });
    const normal = createDb("postgres://u:p@127.0.0.1:1/db");
    expect(small.pool.options.max).toBe(1);
    expect(normal.pool.options.max).toBe(10);
    await small.pool.end();
    await normal.pool.end();
  });
});
