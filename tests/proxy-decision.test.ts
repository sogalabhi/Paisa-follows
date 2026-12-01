import { describe, expect, it } from "vitest";
import { proxyDecision } from "@/lib/proxy-decision";
import { userFromClaims } from "@/lib/supabase/session";

describe("proxyDecision", () => {
  const out = (pathname: string, search = "") => proxyDecision({ pathname, search, signedIn: false });
  const inn = (pathname: string, search = "") => proxyDecision({ pathname, search, signedIn: true });

  it("signed out: app routes go to /login with ?next (home gets no next)", () => {
    expect(out("/")).toEqual({ kind: "redirect", to: "/login", query: undefined });
    expect(out("/groups/abc", "?tab=1")).toEqual({ kind: "redirect", to: "/login", query: { next: "/groups/abc?tab=1" } });
    expect(out("/profile")).toEqual({ kind: "redirect", to: "/login", query: { next: "/profile" } });
    expect(out("/onboarding")).toMatchObject({ kind: "redirect", to: "/login" });
  });

  it("signed out: login and auth routes stay reachable", () => {
    for (const p of ["/login", "/auth/callback", "/auth/signout"]) expect(out(p)).toEqual({ kind: "next" });
  });

  it("signed in: /login bounces to home, everything else passes", () => {
    expect(inn("/login")).toEqual({ kind: "redirect", to: "/" });
    for (const p of ["/", "/profile", "/groups/x/recap", "/auth/callback"]) expect(inn(p)).toEqual({ kind: "next" });
  });
});

describe("userFromClaims", () => {
  const sub = "11111111-1111-4111-8111-111111111111";
  it("accepts a normal signed-in token", () => {
    expect(userFromClaims({ sub, role: "authenticated", email: "a@b.co" })).toEqual({ id: sub, email: "a@b.co" });
    expect(userFromClaims({ sub, role: "authenticated" })).toEqual({ id: sub, email: null });
  });
  it("rejects anything else", () => {
    for (const bad of [null, undefined, "x", 3, {}, { sub }, { sub, role: "anon" }, { sub: "nope", role: "authenticated" },
      { sub: 5, role: "authenticated" }, { sub, role: "authenticated", is_anonymous: true }, { sub, role: "service_role" }]) {
      expect(userFromClaims(bad)).toBeNull();
    }
  });
});
