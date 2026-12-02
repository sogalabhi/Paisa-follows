import { describe, expect, it } from "vitest";
import { originFromHeaders } from "@/lib/request-origin";

const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;
const FB = "https://fallback.example";

describe("originFromHeaders", () => {
  it("uses the forwarded host and proto", () => {
    expect(originFromHeaders(h({ "x-forwarded-host": "paisa-follows.vercel.app", "x-forwarded-proto": "https" }), FB))
      .toBe("https://paisa-follows.vercel.app");
  });
  it("falls back to host, defaults to https", () => {
    expect(originFromHeaders(h({ host: "paisa-follows.vercel.app" }), FB)).toBe("https://paisa-follows.vercel.app");
  });
  it("localhost defaults to http", () => {
    expect(originFromHeaders(h({ host: "localhost:3000" }), FB)).toBe("http://localhost:3000");
  });
  it("takes the first of a comma list", () => {
    expect(originFromHeaders(h({ "x-forwarded-host": "a.example, b.example", "x-forwarded-proto": "https,http" }), FB))
      .toBe("https://a.example");
  });
  it("rejects junk and falls back", () => {
    for (const bad of ["", "evil.com/path", "a b", "x@y.com", "javascript:alert(1)"]) {
      expect(originFromHeaders(h({ host: bad }), FB)).toBe(FB);
    }
    expect(originFromHeaders(h({ host: "a.example", "x-forwarded-proto": "ftp" }), FB)).toBe("https://a.example");
  });
});
