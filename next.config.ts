import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  experimental: {
    // Resume PDFs go through a Server Action: up to 4 MB of file plus form overhead, under Vercel's
    // 4.5 MB request cap. Next's default of 1 MB would reject every real PDF.
    serverActions: { bodySizeLimit: "4.5mb" },
  },
};

export default withNextIntl(nextConfig);
