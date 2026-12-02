import type { NextConfig } from "next";
import { resolveSiteUrl } from "./src/lib/site-url";

// NEXT_PUBLIC_* values are inlined into the bundle at build time, so resolve the Vercel fallback here.
const siteUrl = resolveSiteUrl(process.env);
// Used by the proxy to move visitors off the protected team-scoped *.vercel.app alias (see src/lib/canonical-host.ts).
const canonicalHost = (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? siteUrl ?? "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const isProductionBuild = process.env.VERCEL_ENV === "production" ? "1" : "";

const nextConfig: NextConfig = {
  env: {
    ...(siteUrl ? { NEXT_PUBLIC_SITE_URL: siteUrl } : {}),
    PF_CANONICAL_HOST: canonicalHost,
    PF_IS_PRODUCTION_BUILD: isProductionBuild,
  },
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
