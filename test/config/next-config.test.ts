import { describe, expect, it } from "vitest";
import config from "../../next.config.ts";
import { PDF_MAX_BYTES } from "../../src/lib/pdf/extract.ts";

const toBytes = (limit: string) => {
  const m = /^(\d+(?:\.\d+)?)mb$/i.exec(limit);
  if (!m) throw new Error(`unexpected body size limit: ${limit}`);
  return Number(m[1]) * 1024 * 1024;
};

describe("next.config: PDF rendering", () => {
  it("keeps the renderer out of the server bundle (spec §8)", () => {
    expect(config.serverExternalPackages).toContain("@react-pdf/renderer");
  });
});

describe("next.config: Server Action body size", () => {
  const limit = config.experimental?.serverActions?.bodySizeLimit;

  it("is set explicitly (Next's default is 1 MB, which would reject every PDF)", () => {
    expect(typeof limit).toBe("string");
  });

  it("leaves room for the largest PDF plus form overhead, and stays under Vercel's 4.5 MB request cap", () => {
    const bytes = toBytes(String(limit));
    expect(bytes).toBeGreaterThan(PDF_MAX_BYTES);
    expect(bytes).toBeLessThanOrEqual(4.5 * 1024 * 1024);
  });
});

describe("next.config: the capture page", () => {
  it("cannot be framed by another site", async () => {
    const rules = await config.headers?.();
    const capture = rules?.find((r) => r.source === "/capture");
    expect(capture?.headers).toEqual(
      expect.arrayContaining([
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
      ]),
    );
  });
});

describe("next.config: the reviewer page", () => {
  it("is not indexed, cached, framed or sent as a referrer", async () => {
    const rules = await config.headers?.();
    const share = rules?.find((r) => r.source === "/r/:path*");
    expect(share?.headers).toEqual(
      expect.arrayContaining([
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "no-store" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
      ]),
    );
  });
});
