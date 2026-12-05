import { describe, expect, it } from "vitest";
import { readJobInput } from "../../src/features/jobs/input.ts";
import { fail, ok } from "../../src/lib/result.ts";

const never = () => Promise.reject(new Error("must not fetch"));
const page = (text: string) => () => Promise.resolve(ok({ url: "https://x.test/", text }));

describe("job paste input", () => {
  it("uses pasted text without fetching, and keeps the link as the source", async () => {
    expect(await readJobInput({ text: " post ", url: "https://x.test/a" }, never)).toEqual(
      ok({ text: "post", sourceUrl: "https://x.test/a" }),
    );
  });

  it("fetches a link given alone and cuts a long page", async () => {
    const result = await readJobInput(
      { text: "", url: "https://x.test/" },
      page("a".repeat(30_000)),
    );
    expect(result.ok && result.data.text.length).toBe(20_000);
  });

  it("explains a link that cannot be opened", async () => {
    const result = await readJobInput({ text: "", url: "https://x.test/" }, () =>
      Promise.resolve(fail("upstream", "The site took too long to answer.")),
    );
    expect(result.ok ? "" : result.error.message).toMatch(/Paste the post text instead/);
  });

  it("refuses an empty form and a link that would be unsafe to show", async () => {
    for (const url of ["", "javascript:alert(1)", "data:text/html,x", "nonsense"]) {
      const result = await readJobInput({ text: "post", url }, never);
      expect(result.ok).toBe(url === "");
    }
    expect((await readJobInput({ text: " ", url: " " }, never)).ok).toBe(false);
  });
});
