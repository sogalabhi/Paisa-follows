/**
 * Invite links: token format, the `pf_invite` fallback cookie, and the "where do we send them" rules.
 * Pure functions only, so the proxy, the pages and the tests share one definition.
 */
import { safeNextPath } from "./safe-redirect";

/** Cookie that remembers an invite across sign-in when `?next=` gets lost (e.g. Supabase falls back to the Site URL). */
export const INVITE_COOKIE = "pf_invite";
export const INVITE_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

/** Matches the database: 43 characters of base64url (32 random bytes). */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function isInviteToken(v: unknown): v is string {
  return typeof v === "string" && TOKEN_RE.test(v);
}

export const invitePath = (token: string) => `/invite/${token}`;

/** `/invite/<token>` (optionally with a trailing slash) -> token, else null. */
export function inviteTokenFromPath(pathname: string): string | null {
  const m = /^\/invite\/([^/]+)\/?$/.exec(pathname);
  return m && isInviteToken(m[1]) ? m[1] : null;
}

/** A `next` value (path + optional query) that points at an invite -> its token, else null. */
export function inviteTokenFromNext(next: string | null | undefined): string | null {
  const safe = safeNextPath(next, "");
  if (!safe) return null;
  return inviteTokenFromPath(safe.split(/[?#]/)[0]);
}

/** Cookie options. `secure` only in production so http://localhost still works in development. */
export function inviteCookieOptions(production: boolean) {
  return { httpOnly: true, secure: production, sameSite: "lax" as const, maxAge: INVITE_COOKIE_MAX_AGE, path: "/" };
}

/**
 * Where to send a freshly signed-in user who landed on the home page: the remembered invite, if the cookie holds a
 * well-formed token. A tampered or odd cookie value is ignored. (A real `next` never gets here: the callback already
 * sent them to it, and this runs only for "/".)
 */
export function inviteFallbackTarget(cookieValue: string | null | undefined): string | null {
  return isInviteToken(cookieValue) ? invitePath(cookieValue) : null;
}

/** The text that goes with the link when sharing. */
export function inviteShareText(groupName: string): string {
  return `Join "${groupName}" on Paisa Follows`;
}

/** WhatsApp fallback when the Web Share API is missing. The message and the link are one encoded `text`. */
export function whatsappShareUrl(groupName: string, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${inviteShareText(groupName)}: ${url}`)}`;
}
