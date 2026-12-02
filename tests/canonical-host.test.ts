import { describe, expect, it } from "vitest";
import { canonicalRedirect as r } from "@/lib/canonical-host";

const C = "paisa-follows.vercel.app";
describe("canonicalRedirect", () => {
  it("moves the team alias to the short domain, keeping path and query (incl. ?code)", () => {
    expect(r("paisa-follows-sogalabhis-projects.vercel.app", C, "/?code=abc", true)).toBe("https://paisa-follows.vercel.app/?code=abc");
    expect(r("paisa-follows-sogalabhis-projects.vercel.app", C, "/onboarding", true)).toBe("https://paisa-follows.vercel.app/onboarding");
    expect(r("paisa-follows-abc123-sogalabhis-projects.vercel.app", C, "/x", true)).toBe("https://paisa-follows.vercel.app/x");
  });
  it("never redirects the canonical host itself", () => {
    expect(r("paisa-follows.vercel.app", C, "/", true)).toBeNull();
    expect(r("PAISA-FOLLOWS.vercel.app:443", C, "/", true)).toBeNull();
  });
  it("never moves short to long, even if the canonical setting is wrong", () => {
    expect(r("paisa-follows.vercel.app", "paisa-follows-sogalabhis-projects.vercel.app", "/", true)).toBeNull();
  });
  it("leaves previews, custom domains, localhost and other projects alone", () => {
    expect(r("paisa-follows-git-main-sogalabhis-projects.vercel.app", C, "/", false)).toBeNull();
    expect(r("paisa.example.com", C, "/", true)).toBeNull();
    expect(r("localhost", C, "/", true)).toBeNull();
    expect(r("other-app-sogalabhis-projects.vercel.app", C, "/", true)).toBeNull();
    expect(r("paisa-followsx.vercel.app", C, "/", true)).toBeNull();
    expect(r("evil.paisa-follows-x.vercel.app", C, "/", true)).toBeNull();
  });
  it("does nothing without a canonical host", () => {
    expect(r("paisa-follows-sogalabhis-projects.vercel.app", undefined, "/", true)).toBeNull();
    expect(r("paisa-follows-sogalabhis-projects.vercel.app", "", "/", true)).toBeNull();
  });
});
