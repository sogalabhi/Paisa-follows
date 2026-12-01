/**
 * Canonical site URL. An explicit NEXT_PUBLIC_SITE_URL always wins. Otherwise, on Vercel:
 * production uses VERCEL_PROJECT_PRODUCTION_URL, previews use VERCEL_URL (both are bare hosts, no scheme).
 * Returns undefined when nothing is available (the caller then reports the missing variable).
 */
export interface SiteUrlSources {
  [key: string]: string | undefined;
  NEXT_PUBLIC_SITE_URL?: string;
  VERCEL_ENV?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
  VERCEL_URL?: string;
}

const host = (v: string | undefined) => {
  const t = (v ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return t === "" ? undefined : `https://${t}`;
};

export function resolveSiteUrl(src: SiteUrlSources): string | undefined {
  if (src.NEXT_PUBLIC_SITE_URL !== undefined && src.NEXT_PUBLIC_SITE_URL.trim() !== "") return src.NEXT_PUBLIC_SITE_URL;
  const prod = host(src.VERCEL_PROJECT_PRODUCTION_URL);
  const preview = host(src.VERCEL_URL);
  if (src.VERCEL_ENV === "preview" || src.VERCEL_ENV === "development") return preview ?? prod;
  return prod ?? preview;
}
