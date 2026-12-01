import { describe, expect, it } from "vitest";
import { codeRedirectTarget } from "@/lib/auth-code-redirect";

const CODE = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const cb = (code: string, next: string) => `/auth/callback?${new URLSearchParams({ code, next })}`;

describe("codeRedirectTarget", () => {
  it("forwards a code that landed on the site root", () => {
    expect(codeRedirectTarget("GET", "/", `?code=${CODE}`)).toBe(cb(CODE, "/"));
  });
  it("keeps the original path and other params as next, without the code", () => {
    expect(codeRedirectTarget("GET", "/groups/abc", `?q=1&code=${CODE}&z=2`)).toBe(cb(CODE, "/groups/abc?q=1&z=2"));
  });
  it("leaves the real callback alone", () => {
    expect(codeRedirectTarget("GET", "/auth/callback", `?code=${CODE}&next=%2F`)).toBeNull();
  });
  it("ignores non-GET, missing, empty and odd codes", () => {
    expect(codeRedirectTarget("POST", "/", `?code=${CODE}`)).toBeNull();
    expect(codeRedirectTarget("GET", "/", "")).toBeNull();
    expect(codeRedirectTarget("GET", "/", "?code=")).toBeNull();
    expect(codeRedirectTarget("GET", "/", "?code=short")).toBeNull();
    expect(codeRedirectTarget("GET", "/", `?code=${"x".repeat(600)}`)).toBeNull();
    expect(codeRedirectTarget("GET", "/", "?code=<script>alert(1)</script>")).toBeNull();
  });
  it("next is always a same-site path (open-redirect safe)", () => {
    const t = codeRedirectTarget("GET", "//evil.com/x", `?code=${CODE}`);
    expect(t).toBe(cb(CODE, "/"));
    const u = new URL(t as string, "https://site.example");
    expect(u.origin).toBe("https://site.example");
    expect(new URL(u.searchParams.get("next") as string, "https://site.example").origin).toBe("https://site.example");
  });
  it("encodes next safely", () => {
    const t = codeRedirectTarget("GET", "/groups/x", `?category=a%26b&code=${CODE}`) as string;
    expect(new URL(t, "https://s").searchParams.get("next")).toBe("/groups/x?category=a%26b");
  });
});
