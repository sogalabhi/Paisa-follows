/**
 * The origin the person is actually using (e.g. https://paisa-follows.vercel.app), taken from the request's
 * forwarded host. Links we show people must use this, not NEXT_PUBLIC_SITE_URL: when that env var pointed at the
 * team-scoped Vercel URL, every shared link led to Vercel's "Request access" page.
 * Falls back to `fallback` when the header is missing or doesn't look like a host.
 */
export function originFromHeaders(get: (name: string) => string | null, fallback: string): string {
  const host = (get("x-forwarded-host") ?? get("host") ?? "").split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return fallback;
  const protoRaw = (get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  const proto = protoRaw === "http" || protoRaw === "https" ? protoRaw : host.startsWith("localhost") ? "http" : "https";
  return `${proto}://${host}`;
}
