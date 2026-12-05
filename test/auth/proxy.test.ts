import { describe, expect, it } from "vitest";
import { config } from "../../src/proxy.ts";

/**
 * The matcher decides which paths get the optimistic sign-in redirect. It must exclude whole path
 * segments, not prefixes: `/apiary` or `/sign-in-help` must still be redirected when signed out.
 * (The redirect is only UX; the real check is in every action, route and page.)
 */
const [matcher] = config.matcher;
const matched = (path: string) => new RegExp(`^${matcher ?? ""}$`).test(path);

describe("proxy matcher", () => {
  it("redirects ordinary app paths", () => {
    for (const p of ["/", "/profile", "/profile/import", "/jobs/123", "/settings"]) {
      expect(matched(p), p).toBe(true);
    }
  });

  it("skips the sign-in page, the API and Next's static assets, by whole segment", () => {
    for (const p of [
      "/sign-in",
      "/sign-in/",
      // Public: it must receive the page before the sign-in (spec §12). It reads no data.
      "/capture",
      // Public: a reviewer has no account (spec §12). The share token protects it.
      "/r/abc",
      "/api",
      "/api/health",
      "/api/auth/sign-in/email",
      "/_next/static/chunks/a.js",
      "/_next/image",
      "/favicon.ico",
    ]) {
      expect(matched(p), p).toBe(false);
    }
  });

  it("does not skip paths that merely start with an excluded word", () => {
    for (const p of [
      "/apiary",
      "/sign-in-help",
      "/sign-inx/page",
      "/captured",
      "/resumes/abc",
      "/rx",
      "/settings/capture",
      "/_next/staticx",
      "/favicon.icon",
    ]) {
      expect(matched(p), p).toBe(true);
    }
  });
});
