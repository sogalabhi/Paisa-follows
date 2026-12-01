import type { NextConfig } from "next";
import { resolveSiteUrl } from "./src/lib/site-url";

// NEXT_PUBLIC_* values are inlined into the bundle at build time, so resolve the Vercel fallback here.
const siteUrl = resolveSiteUrl(process.env);

const nextConfig: NextConfig = {
  ...(siteUrl ? { env: { NEXT_PUBLIC_SITE_URL: siteUrl } } : {}),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
