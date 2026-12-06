import { describe, expect, it, vi } from "vitest";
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

  it("survives an error on an idle connection instead of crashing the process", async () => {
    const { pool } = createDb("postgres://u:p@127.0.0.1:1/db");
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(pool.listenerCount("error")).toBeGreaterThan(0);
    expect(() => pool.emit("error", new Error("terminating connection"))).not.toThrow();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    await pool.end();
  });
});
