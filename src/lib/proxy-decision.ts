import { isPublicPath } from "@/lib/public-paths";
import { inviteFallbackTarget, inviteTokenFromPath } from "@/lib/invite";

/** What to do with the `pf_invite` cookie on the response. */
export type InviteCookieAction = { set: string } | { clear: true };

export type ProxyDecision =
  | { kind: "next"; inviteCookie?: InviteCookieAction }
  | { kind: "redirect"; to: string; query?: Record<string, string>; inviteCookie?: InviteCookieAction };

/** What the proxy does for a request, given only the path, whether the session verified, and the invite cookie. */
export function proxyDecision(input: {
  pathname: string; search: string; signedIn: boolean; inviteCookie?: string | null;
  /** A router prefetch must never consume the one-time invite redirect. */
  prefetch?: boolean;
}): ProxyDecision {
  const { pathname, search, signedIn, inviteCookie, prefetch } = input;
  const hasCookie = inviteCookie !== undefined && inviteCookie !== null;
  if (!signedIn && !isPublicPath(pathname)) {
    return { kind: "redirect", to: "/login", query: pathname === "/" ? undefined : { next: `${pathname}${search}` } };
  }
  if (signedIn && pathname === "/login") return { kind: "redirect", to: "/" };

  const token = inviteTokenFromPath(pathname);
  // Signed out on an invite: remember it, in case `next` is lost on the way through sign-in.
  if (!signedIn && token) return { kind: "next", inviteCookie: { set: token } };
  // Signed in and looking at an invite: the cookie has done its job.
  if (signedIn && pathname.startsWith("/invite/")) return hasCookie && !prefetch ? { kind: "next", inviteCookie: { clear: true } } : { kind: "next" };
  // Signed in, on the home page, with a remembered invite: go there once (the cookie is cleared on the way).
  if (signedIn && pathname === "/" && hasCookie && !prefetch) {
    const target = inviteFallbackTarget(inviteCookie);
    if (target) return { kind: "redirect", to: target, inviteCookie: { clear: true } };
    return { kind: "next", inviteCookie: { clear: true } }; // junk value: drop it
  }
  return { kind: "next" };
}
