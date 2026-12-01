import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  INVITE_COOKIE, INVITE_COOKIE_MAX_AGE, inviteCookieOptions, inviteFallbackTarget, invitePath, inviteShareText,
  inviteTokenFromNext, inviteTokenFromPath, isInviteToken, whatsappShareUrl,
} from "@/lib/invite";
import { safeNextPath } from "@/lib/safe-redirect";
import { isPublicPath } from "@/lib/public-paths";
import { codeRedirectTarget } from "@/lib/auth-code-redirect";
import { proxyDecision } from "@/lib/proxy-decision";
import { toUserMessage } from "@/lib/errors";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCde";
const OTHER = "ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210_-ZyXwV";

describe("token and paths", () => {
  it("accepts exactly 43 base64url characters", () => {
    expect(TOKEN).toHaveLength(43);
    expect(isInviteToken(TOKEN)).toBe(true);
    for (const bad of ["", "short", TOKEN + "a", TOKEN.slice(1), TOKEN.slice(1) + "+", TOKEN.slice(1) + "/", TOKEN.slice(1) + "=", TOKEN.slice(1) + " ", null, undefined, 5]) {
      expect(isInviteToken(bad)).toBe(false);
    }
  });

  it("builds and parses /invite/<token>", () => {
    expect(invitePath(TOKEN)).toBe(`/invite/${TOKEN}`);
    expect(inviteTokenFromPath(`/invite/${TOKEN}`)).toBe(TOKEN);
    expect(inviteTokenFromPath(`/invite/${TOKEN}/`)).toBe(TOKEN);
    for (const bad of ["/invite", "/invite/", `/invite/${TOKEN}/x`, "/invite/short", `/invites/${TOKEN}`, `/x/invite/${TOKEN}`, `//invite/${TOKEN}`]) {
      expect(inviteTokenFromPath(bad)).toBeNull();
    }
  });

  it("finds the token in a `next` value, ignoring query, and rejects unsafe or other values", () => {
    expect(inviteTokenFromNext(`/invite/${TOKEN}`)).toBe(TOKEN);
    expect(inviteTokenFromNext(`/invite/${TOKEN}?utm=x#y`)).toBe(TOKEN);
    for (const bad of [null, undefined, "", "/", "/groups/1", `//evil.com/invite/${TOKEN}`, `https://x.com/invite/${TOKEN}`, `/\\invite/${TOKEN}`, "/invite/nope"]) {
      expect(inviteTokenFromNext(bad)).toBeNull();
    }
  });
});

describe("safe-redirect keeps invite paths", () => {
  it("passes /invite/<token> through untouched, with or without a query", () => {
    expect(safeNextPath(`/invite/${TOKEN}`)).toBe(`/invite/${TOKEN}`);
    expect(safeNextPath(`/invite/${TOKEN}?a=b`)).toBe(`/invite/${TOKEN}?a=b`);
  });
  it("still blocks open redirects that mention an invite", () => {
    for (const bad of [`//evil.com/invite/${TOKEN}`, `/\\evil.com/invite/${TOKEN}`, `https://evil.com/invite/${TOKEN}`, `/invite/${TOKEN}\n`]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });
  it("survives encoding into a query string and back (the login -> callback hop)", () => {
    const next = invitePath(TOKEN);
    const callback = `/auth/callback?next=${encodeURIComponent(next)}`;
    expect(safeNextPath(new URL(callback, "https://s.example").searchParams.get("next"))).toBe(next);
    const login = `/login?next=${encodeURIComponent(next)}`;
    expect(safeNextPath(new URL(login, "https://s.example").searchParams.get("next"))).toBe(next);
  });
  it("the stray ?code= forwarder keeps an invite as `next`", () => {
    const to = codeRedirectTarget("GET", `/invite/${TOKEN}`, "?code=a1b2c3d4-e5f6-7890");
    expect(to).toBe(`/auth/callback?${new URLSearchParams({ code: "a1b2c3d4-e5f6-7890", next: `/invite/${TOKEN}` })}`);
  });
});

describe("public paths", () => {
  it("invite links are public, nothing near them is", () => {
    expect(isPublicPath(`/invite/${TOKEN}`)).toBe(true);
    expect(isPublicPath("/invite/")).toBe(true);
    for (const p of ["/invite", "/invitex/a", "/groups/x", "/onboarding", "/"]) expect(isPublicPath(p)).toBe(false);
  });
});

describe("proxyDecision and /invite/*", () => {
  const out = (pathname: string, extra: object = {}) => proxyDecision({ pathname, search: "", signedIn: false, ...extra });
  const inn = (pathname: string, extra: object = {}) => proxyDecision({ pathname, search: "", signedIn: true, ...extra });

  it("signed out: the invite page is reachable (no login redirect) and the token is remembered", () => {
    expect(out(`/invite/${TOKEN}`)).toEqual({ kind: "next", inviteCookie: { set: TOKEN } });
    expect(out(`/invite/${TOKEN}/`)).toEqual({ kind: "next", inviteCookie: { set: TOKEN } });
  });
  it("signed out: a malformed token is reachable but nothing is remembered", () => {
    expect(out("/invite/not-a-token")).toEqual({ kind: "next" });
    expect(out("/invite/")).toEqual({ kind: "next" });
  });
  it("signed out: other app routes still go to login", () => {
    expect(out("/invite")).toMatchObject({ kind: "redirect", to: "/login" });
    expect(out("/groups/abc")).toMatchObject({ kind: "redirect", to: "/login" });
  });
  it("signed in: the invite page passes and drops a stale cookie, only when there is one", () => {
    expect(inn(`/invite/${TOKEN}`)).toEqual({ kind: "next" });
    expect(inn(`/invite/${TOKEN}`, { inviteCookie: OTHER })).toEqual({ kind: "next", inviteCookie: { clear: true } });
  });
  it("signed in on home with a remembered invite: redirect once to it and clear the cookie", () => {
    expect(inn("/", { inviteCookie: TOKEN })).toEqual({ kind: "redirect", to: `/invite/${TOKEN}`, inviteCookie: { clear: true } });
  });
  it("home without the cookie, or with a junk cookie, does not redirect (junk is dropped)", () => {
    expect(inn("/")).toEqual({ kind: "next" });
    expect(inn("/", { inviteCookie: null })).toEqual({ kind: "next" });
    expect(inn("/", { inviteCookie: "../../etc/passwd" })).toEqual({ kind: "next", inviteCookie: { clear: true } });
    expect(inn("/", { inviteCookie: "//evil.com" })).toEqual({ kind: "next", inviteCookie: { clear: true } });
  });
  it("only the home page uses the fallback; other pages leave the cookie alone", () => {
    for (const p of ["/profile", "/groups/x", "/onboarding", "/analytics"]) expect(inn(p, { inviteCookie: TOKEN })).toEqual({ kind: "next" });
  });
  it("a router prefetch of home never spends the one-time redirect", () => {
    expect(inn("/", { inviteCookie: TOKEN, prefetch: true })).toEqual({ kind: "next" });
    expect(inn(`/invite/${TOKEN}`, { inviteCookie: TOKEN, prefetch: true })).toEqual({ kind: "next" });
  });
  it("signed out on home still goes to login (cookie ignored)", () => {
    expect(out("/", { inviteCookie: TOKEN })).toEqual({ kind: "redirect", to: "/login", query: undefined });
  });
});

describe("pf_invite cookie", () => {
  it("is httpOnly, lax, 7 days, site-wide; secure only in production", () => {
    expect(INVITE_COOKIE).toBe("pf_invite");
    expect(INVITE_COOKIE_MAX_AGE).toBe(7 * 24 * 3600);
    expect(inviteCookieOptions(true)).toEqual({ httpOnly: true, secure: true, sameSite: "lax", maxAge: 604800, path: "/" });
    expect(inviteCookieOptions(false).secure).toBe(false);
  });
  it("the fallback target is the invite path for a good token and nothing else", () => {
    expect(inviteFallbackTarget(TOKEN)).toBe(`/invite/${TOKEN}`);
    for (const bad of [null, undefined, "", "abc", `${TOKEN}/../x`, "https://evil.com"]) expect(inviteFallbackTarget(bad)).toBeNull();
  });
});

describe("share", () => {
  const url = `https://paisa-follows.vercel.app/invite/${TOKEN}`;
  it("WhatsApp fallback puts the message and link in one encoded text", () => {
    const w = whatsappShareUrl('Coorg "trip" & co', url);
    expect(w.startsWith("https://wa.me/?text=")).toBe(true);
    expect(w.slice("https://wa.me/?text=".length)).not.toMatch(/[\s"&]/); // nothing raw that could end the parameter early
    expect(decodeURIComponent(w.slice("https://wa.me/?text=".length))).toBe(`${inviteShareText('Coorg "trip" & co')}: ${url}`);
  });
});

describe("error messages", () => {
  it("maps the invite error codes to friendly text", () => {
    expect(toUserMessage({ message: "PF_INVITE_INVALID: this invite link does not work" })).toBe("This invite link doesn't work anymore. Ask the group admin for a new one.");
    expect(toUserMessage({ message: "PF_INVITE_LIMIT: too many" })).toMatch(/joined a lot of groups/);
    expect(toUserMessage({ message: "PF_NOT_ONBOARDED: x" })).toMatch(/profile/);
  });
});

describe("source guards", () => {
  const SRC = path.resolve(import.meta.dirname, "../src");
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(d, e.name)] : []);
  const files = walk(SRC).map((f) => ({ f: path.relative(SRC, f), text: fs.readFileSync(f, "utf8") }));

  it("joining happens only in a server action (POST), never while rendering a page or route", () => {
    expect(files.filter((x) => x.text.includes("join_group_via_invite")).map((x) => x.f)).toEqual(["lib/actions/invites.ts"]);
    expect(files.find((x) => x.f === "lib/actions/invites.ts")?.text.startsWith('"use server"')).toBe(true);
  });

  it("the group_invites table is never queried directly (the token only comes from the admin RPCs)", () => {
    expect(files.filter((x) => /["'`]group_invites["'`]/.test(x.text)).map((x) => x.f)).toEqual([]);
  });

  it("the invite page is marked noindex and carries no group details in metadata", () => {
    const page = files.find((x) => x.f === "app/invite/[token]/page.tsx")!.text;
    expect(page).toMatch(/robots:\s*\{\s*index:\s*false/);
    expect(page).not.toMatch(/generateMetadata|openGraph|twitter/);
  });
});
