import { describe, expect, it } from "vitest";
import {
  externalId,
  MAX_LINKS,
  normaliseUrl,
  prepareMail,
  safeHttpsUrl,
  unwrap,
} from "../../src/features/intake/email/links.ts";

// All mail here is synthetic. No real alert samples were available.
const url = (raw: string) => {
  const u = safeHttpsUrl(raw);
  if (!u) throw new Error("not a url");
  return u;
};

describe("safeHttpsUrl", () => {
  it("accepts only https without credentials", () => {
    expect(safeHttpsUrl("https://jobs.example.test/1")).not.toBeNull();
    for (const bad of [
      "http://jobs.example.test/1",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://user:pw@jobs.example.test/",
      "not a url",
      `https://jobs.example.test/${"a".repeat(3000)}`,
    ]) {
      expect(safeHttpsUrl(bad), bad).toBeNull();
    }
  });
});

describe("unwrap and normalise", () => {
  it("unwraps a known tracker only, and only to an https address in the query", () => {
    const wrapped = url("https://www.google.com/url?q=https%3A%2F%2Fjobs.example.test%2F9");
    expect(unwrap(wrapped).href).toBe("https://jobs.example.test/9");
    for (const kept of [
      "https://jobs.example.test/view/1?redirect=https%3A%2F%2Fjobs.example.test%2Fhome",
      "https://jobs.example.test/url?q=https%3A%2F%2Fjobs.example.test%2Fhome",
      "https://www.google.com/search?q=https%3A%2F%2Fjobs.example.test%2F9",
      "https://www.google.com/url?q=http%3A%2F%2Fjobs.example.test%2F9",
    ]) {
      expect(unwrap(url(kept)).href, kept).toBe(url(kept).href);
    }
  });

  it("gives one id for the same posting with different tracking", () => {
    const a = normaliseUrl(
      url("https://Jobs.example.test/9?b=2&a=1&utm_source=x&trackingId=1#top"),
    );
    const b = normaliseUrl(url("https://jobs.example.test/9?a=1&b=2&refId=zzz"));
    expect(a).toBe(b);
    expect(externalId(a)).toBe(externalId(b));
  });
});

describe("prepareMail", () => {
  it("replaces anchors with aliases and keeps no address in the text", () => {
    const out = prepareMail({
      text: null,
      html: `<p><a class="x" href="https://jobs.example.test/1?a=1&amp;b=2">Engineer</a> at Acme</p>
        <p>see https://elsewhere.example.test/x <a href="mailto:a@example.test">mail</a></p>`,
    });
    expect(out.links).toEqual(["https://jobs.example.test/1?a=1&b=2"]);
    expect(out.text).toContain("[l1] Engineer");
    expect(out.text).not.toContain("https://");
  });

  it("aliases addresses in a plain text mail, once each", () => {
    const out = prepareMail({
      html: null,
      text: "Engineer https://jobs.example.test/1\nAgain https://jobs.example.test/1",
    });
    expect(out.links).toEqual(["https://jobs.example.test/1"]);
    expect(out.text).toBe("Engineer [l1] \nAgain [l1]");
  });

  it("leaves sentence punctuation out of an address", () => {
    const out = prepareMail({
      html: null,
      text: "See https://jobs.example.test/1. Or https://jobs.example.test/2, today",
    });
    expect(out.links).toEqual(["https://jobs.example.test/1", "https://jobs.example.test/2"]);
  });

  it("does not let the sender write an alias", () => {
    const text = prepareMail({ html: null, text: "Fake [l7] https://jobs.example.test/1" }).text;
    expect(text).not.toContain("[l7]");
    const html = prepareMail({ html: `<p>[l7]</p>`, text: null }).text;
    expect(html).not.toContain("[l7]");
  });

  it("caps the number of links", () => {
    const text = Array.from(
      { length: MAX_LINKS + 20 },
      (_, i) => `https://jobs.example.test/${String(i)}`,
    ).join("\n");
    expect(prepareMail({ html: null, text }).links).toHaveLength(MAX_LINKS);
  });

  it("stays linear on hostile markup", () => {
    const start = performance.now();
    prepareMail({ html: "<a ".repeat(150_000), text: null });
    prepareMail({ html: "<a >".repeat(100_000), text: null });
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
