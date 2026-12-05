import { describe, expect, it } from "vitest";
import {
  CAPTURE_MAX_CHARS,
  jobTextOf,
  keepCapture,
  PAGE_MESSAGE,
  parseFragment,
  parsePayload,
  readMessage,
  restoreCapture,
} from "../../src/features/intake/capture/payload.ts";
import { JOB_MAX_CHARS } from "../../src/features/jobs/prompt.ts";

const PAGE = { url: "https://jobs.example.test/1", title: "Engineer", text: "We need React." };
const opener = {};
const event = (over: Record<string, unknown> = {}) => ({
  source: opener,
  origin: "https://jobs.example.test",
  data: { type: PAGE_MESSAGE, payload: PAGE },
  ...over,
});
const hash = (value: unknown) => `#c=${encodeURIComponent(JSON.stringify(value))}`;

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

describe("capture payload shape", () => {
  it("takes a web address, a title and text up to the cap, and nothing else", () => {
    expect(parsePayload({ ...PAGE, extra: 1 })).toEqual(PAGE);
    expect(parsePayload({ ...PAGE, text: "x".repeat(CAPTURE_MAX_CHARS) })).not.toBeNull();
  });

  it("refuses everything else", () => {
    const bad: unknown[] = [
      null,
      "text",
      [],
      { url: PAGE.url, title: "t" },
      { ...PAGE, text: "   " },
      { ...PAGE, text: 5 },
      { ...PAGE, title: null },
      { ...PAGE, text: "x".repeat(CAPTURE_MAX_CHARS + 1) },
      { ...PAGE, title: "x".repeat(501) },
      { ...PAGE, url: "javascript:alert(1)" },
      { ...PAGE, url: "data:text/html,hi" },
      { ...PAGE, url: "https://user:pw@jobs.example.test/" },
      { ...PAGE, url: "not a url" },
      { ...PAGE, url: `https://jobs.example.test/${"x".repeat(2100)}` },
    ];
    for (const value of bad) expect(parsePayload(value), JSON.stringify(value)).toBeNull();
  });
});

describe("capture message", () => {
  it("is accepted from the opener, whose origin matches the address it claims", () => {
    expect(readMessage(event(), opener)).toEqual({ page: PAGE });
  });

  it("is ignored from any other window, with no opener, or of another kind", () => {
    expect(readMessage(event({ source: {} }), opener)).toBeNull();
    expect(readMessage(event({ source: null }), null)).toBeNull();
    expect(readMessage(event(), null)).toBeNull();
    expect(readMessage(event({ data: { type: "other" } }), opener)).toBeNull();
    expect(readMessage(event({ data: "hello" }), opener)).toBeNull();
  });

  it("is refused when it is malformed or claims another site's address", () => {
    expect(readMessage(event({ data: { type: PAGE_MESSAGE } }), opener)).toBe("malformed");
    expect(readMessage(event({ origin: "https://evil.example.test" }), opener)).toBe("malformed");
    expect(readMessage(event({ origin: "null" }), opener)).toBe("malformed");
  });
});

describe("capture fragment", () => {
  it("reads a payload, or says why not", () => {
    expect(parseFragment("")).toBeNull();
    expect(parseFragment("#section")).toBeNull();
    expect(parseFragment(hash(PAGE))).toEqual({ page: PAGE });
    expect(parseFragment("#c=%E0%A4%A")).toBe("malformed");
    expect(parseFragment("#c=not-json")).toBe("malformed");
    expect(parseFragment(hash({ url: PAGE.url }))).toBe("malformed");
    expect(parseFragment(`#c=${"a".repeat(700_000)}`)).toBe("malformed");
  });
});

describe("capture kept across sign-in", () => {
  it("restores what was kept, once validated, for half an hour", () => {
    const store = memory();
    keepCapture(store, { page: PAGE, checked: true }, 1000);
    expect(restoreCapture(store, 2000)).toEqual({ page: PAGE, checked: true });
    expect(restoreCapture(store, 1000 + 31 * 60_000)).toBeNull();
    expect(store.map.size).toBe(0);
  });

  it("drops anything that is not a kept capture", () => {
    for (const raw of ["x", "null", '{"at":1}', '{"at":1,"page":{"url":"javascript:1"}}']) {
      const store = memory();
      store.setItem("capture", raw);
      expect(restoreCapture(store, 1), raw).toBeNull();
    }
  });

  it("survives a browser that refuses storage", () => {
    const refuse = () => {
      throw new Error("blocked");
    };
    const store = { getItem: refuse, setItem: refuse, removeItem: refuse };
    keepCapture(store, { page: PAGE, checked: false }, 1);
    expect(restoreCapture(store, 1)).toBeNull();
  });
});

describe("capture to job text", () => {
  it("puts the title first and cuts to what a job may hold", () => {
    expect(jobTextOf(PAGE)).toBe("Engineer\n\nWe need React.");
    expect(jobTextOf({ ...PAGE, text: "y".repeat(50_000) })).toHaveLength(JOB_MAX_CHARS);
  });
});
