import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // The PDF renderer loads its own font and layout files, so it must not be bundled (spec §8).
  serverExternalPackages: ["@react-pdf/renderer"],
  // The capture page has a Save button and takes content from other sites: it is never framed.
  headers: () =>
    Promise.resolve([
      {
        source: "/capture",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      // The reviewer page is public and its address holds the share token: nothing may index, cache,
      // frame or pass it on.
      {
        source: "/r/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ]),
  experimental: {
    // Resume PDFs go through a Server Action: up to 4 MB of file plus form overhead, under Vercel's
    // 4.5 MB request cap. Next's default of 1 MB would reject every real PDF.
    serverActions: { bodySizeLimit: "4.5mb" },
  },
};

export default withNextIntl(nextConfig);
