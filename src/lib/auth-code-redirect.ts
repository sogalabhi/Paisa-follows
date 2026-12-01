import { safeNextPath } from "./safe-redirect";

const CODE_RE = /^[A-Za-z0-9._~-]{8,512}$/;

/**
 * If Supabase sends a sign-in `?code=` to some page other than /auth/callback (it falls back to the Site URL
 * when the redirect URL is not on its allow-list), return the callback URL (path + query) that finishes the
 * sign-in, keeping the page the user was heading to as `next`. Returns null when nothing should change.
 */
export function codeRedirectTarget(method: string, pathname: string, search: string): string | null {
  if (method !== "GET") return null;
  if (pathname === "/auth/callback" || pathname.startsWith("/auth/callback/")) return null;
  const params = new URLSearchParams(search);
  const code = params.get("code");
  if (code === null || !CODE_RE.test(code)) return null;
  params.delete("code");
  const rest = params.toString();
  const next = safeNextPath(`${pathname}${rest ? `?${rest}` : ""}`);
  return `/auth/callback?${new URLSearchParams({ code, next }).toString()}`;
}
