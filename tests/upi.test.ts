import { describe, expect, it } from "vitest";
import { buildUpiLink, truncateCodePoints } from "@/lib/money";

describe("buildUpiLink", () => {
  it("builds the documented shape with encoded values and 2-decimal rupees", () => {
    expect(buildUpiLink({ upiId: "rahul@okhdfcbank", payeeName: "Rahul Sharma", amountPaise: 45000, note: "Goa trip" }))
      .toBe("upi://pay?pa=rahul%40okhdfcbank&pn=Rahul%20Sharma&am=450.00&cu=INR&tn=Goa%20trip");
  });
  it("amount formatting", () => {
    const am = (p: number) => buildUpiLink({ upiId: "a@b", payeeName: "n", amountPaise: p, note: "" }).match(/am=([^&]+)/)![1];
    expect(am(1)).toBe("0.01");
    expect(am(100)).toBe("1.00");
    expect(am(120050)).toBe("1200.50");
    expect(am(123456700)).toBe("1234567.00"); // no grouping commas
  });
  it("encodes reserved characters so params cannot be injected", () => {
    const link = buildUpiLink({ upiId: "a.b-c_d@ybl", payeeName: "A&B #1 (x) *!'", amountPaise: 100, note: "x=1&am=999999#frag ₹" });
    const q = link.slice("upi://pay?".length);
    const params = new URLSearchParams(q);
    expect([...params.keys()]).toEqual(["pa", "pn", "am", "cu", "tn"]);
    expect(params.get("pn")).toBe("A&B #1 (x) *!'");
    expect(params.get("tn")).toBe("x=1&am=999999#frag ₹");
    expect(params.get("am")).toBe("1.00");
    expect(link).not.toMatch(/[ #'()*!]/);
  });
  it("unicode names", () => {
    const link = buildUpiLink({ upiId: "a@b", payeeName: "राहुल", amountPaise: 100, note: "" });
    expect(new URLSearchParams(link.split("?")[1]).get("pn")).toBe("राहुल");
  });
  it("truncates note to 50 code points without splitting emoji pairs", () => {
    expect(truncateCodePoints("a".repeat(60), 50)).toHaveLength(50);
    const t = truncateCodePoints("😀".repeat(60), 50);
    expect(Array.from(t)).toHaveLength(50);
    const link = buildUpiLink({ upiId: "a@b", payeeName: "n", amountPaise: 100, note: "😀".repeat(60) });
    expect(() => decodeURIComponent(link)).not.toThrow();
  });
  it("rejects invalid amounts", () => {
    for (const a of [0, -1, 1.5, NaN, Infinity]) {
      expect(() => buildUpiLink({ upiId: "a@b", payeeName: "n", amountPaise: a, note: "" })).toThrow();
    }
  });
});
