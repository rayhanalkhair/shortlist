import { describe, expect, it } from "vitest";
import {
  bookmarkletHref,
  bookmarkletSource,
} from "../../src/features/intake/capture/bookmarklet.ts";
import {
  CAPTURE_MAX_CHARS,
  FRAGMENT_TEXT_MAX,
  PAGE_MESSAGE,
  parseFragment,
  parsePayload,
  READY_MESSAGE,
} from "../../src/features/intake/capture/payload.ts";

const APP = "https://app.example.test";
const BODY = `Frontend Engineer at Acme. ${"We build with React. ".repeat(20)}`;

type Listener = (event: { source: unknown; origin: string; data: unknown }) => void;

/** A fixture page: only what the bookmarklet touches. */
function fixture(over: { body?: string; selection?: string; blocked?: boolean } = {}) {
  const posted: { message: { type: string; payload: unknown }; target: string }[] = [];
  const opened: [string, string, string | undefined][] = [];
  const listeners: Listener[] = [];
  const timers: (() => void)[] = [];
  const buttons: { textContent: string; click: () => void; removed: boolean }[] = [];
  const alerts: string[] = [];
  const popup = {
    closed: false,
    postMessage: (message: { type: string; payload: unknown }, target: string) =>
      posted.push({ message, target }),
  };
  const window = {
    getSelection: () => over.selection ?? "",
    open: (url: string, name: string, features?: string) => {
      opened.push([url, name, features]);
      return over.blocked ? null : popup;
    },
    addEventListener: (_: string, listener: Listener) => listeners.push(listener),
    setTimeout: (fn: () => void) => timers.push(fn),
    alert: (text: string) => alerts.push(text),
  };
  const document = {
    title: "Frontend Engineer | Acme",
    body: { innerText: over.body ?? BODY, appendChild: () => undefined },
    createElement: () => {
      let onClick = () => {};
      const button = {
        textContent: "",
        type: "",
        style: {} as Record<string, string>,
        removed: false,
        addEventListener: (_: string, fn: () => void) => {
          onClick = fn;
        },
        remove: () => {
          button.removed = true;
        },
        click: () => {
          onClick();
        },
      };
      buttons.push(button);
      return button;
    },
  };
  const location = { href: "https://jobs.example.test/post/1" };
  const run = () => {
    // The same text the browser runs from the bookmark.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    new Function("window", "document", "location", bookmarkletSource(APP))(
      window,
      document,
      location,
    );
  };
  const ready = (over: Partial<Parameters<Listener>[0]> = {}) => {
    for (const listener of listeners) {
      listener({ source: popup, origin: APP, data: { type: READY_MESSAGE }, ...over });
    }
  };
  const wait = () => {
    for (const fn of timers) fn();
  };
  return { run, ready, wait, posted, opened, buttons, alerts };
}

describe("bookmarklet", () => {
  it("opens capture and, once asked, posts the page the capture screen accepts", () => {
    const page = fixture();
    page.run();
    expect(page.opened).toEqual([[`${APP}/capture`, "_blank", undefined]]);
    expect(page.posted).toEqual([]);
    page.ready();
    expect(page.posted).toHaveLength(1);
    expect(page.posted[0]?.target).toBe(APP);
    expect(page.posted[0]?.message.type).toBe(PAGE_MESSAGE);
    expect(parsePayload(page.posted[0]?.message.payload)).toEqual({
      url: "https://jobs.example.test/post/1",
      title: "Frontend Engineer | Acme",
      text: BODY.trim(),
    });
    page.wait();
    expect(page.buttons).toEqual([]);
  });

  it("sends nothing to any other window, origin or message", () => {
    const page = fixture();
    page.run();
    page.ready({ source: {} });
    page.ready({ origin: "https://evil.example.test" });
    page.ready({ data: { type: "other" } });
    page.ready({ data: null });
    expect(page.posted).toEqual([]);
  });

  it("sends a long selection instead of the page, and cuts an oversize page", () => {
    const selected = fixture({ selection: "s".repeat(300) });
    selected.run();
    selected.ready();
    expect(selected.posted[0]?.message.payload).toMatchObject({ text: "s".repeat(300) });

    const huge = fixture({ selection: "short", body: "b".repeat(90_000) });
    huge.run();
    huge.ready();
    expect(huge.posted[0]?.message.payload).toMatchObject({ text: "b".repeat(CAPTURE_MAX_CHARS) });
  });

  it("offers the address fallback when the capture page never answers", () => {
    const page = fixture({ body: "z".repeat(20_000) });
    page.run();
    page.wait();
    expect(page.buttons.map((b) => b.textContent)).toEqual(["Send this page another way"]);
    page.buttons[0]?.click();
    const [url, name, features] = page.opened[1] ?? ["", "", ""];
    expect([name, features]).toEqual(["_blank", "noopener"]);
    expect(url.startsWith(`${APP}/capture#c=`)).toBe(true);
    const read = parseFragment(url.slice(url.indexOf("#")));
    expect(read).not.toBe("malformed");
    expect(read && read !== "malformed" && read.page.text).toHaveLength(FRAGMENT_TEXT_MAX);
    expect(page.buttons[0]?.removed).toBe(true);
  });

  it("offers the fallback at once when the window is blocked, with the selection if any", () => {
    const page = fixture({ blocked: true, selection: "only this part" });
    page.run();
    expect(page.buttons).toHaveLength(1);
    page.buttons[0]?.click();
    const read = parseFragment(new URL(page.opened[1]?.[0] ?? "").hash);
    expect(read).toMatchObject({ page: { text: "only this part" } });
  });

  it("survives text cut through the middle of an emoji", () => {
    const page = fixture({ body: `${"a".repeat(FRAGMENT_TEXT_MAX - 1)}😀 more` });
    expect(() => {
      page.run();
    }).not.toThrow();
  });

  it("says so on a page with no text", () => {
    const page = fixture({ body: "   " });
    page.run();
    expect(page.alerts).toHaveLength(1);
    expect(page.opened).toEqual([]);
  });

  it("makes a javascript: address that decodes back to the source", () => {
    const href = bookmarkletHref(APP);
    expect(href.startsWith("javascript:")).toBe(true);
    expect(href).not.toMatch(/[\s#"]/);
    expect(decodeURIComponent(href.slice("javascript:".length))).toBe(bookmarkletSource(APP));
  });
});
