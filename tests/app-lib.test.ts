import { describe, expect, it, vi } from "vitest";
import { parseEnv } from "@/lib/env-schema";
import { GENERIC_ERROR, logServerError, toAuthMessage, toUserMessage } from "@/lib/errors";
import { safeNextPath } from "@/lib/safe-redirect";
import { isPublicPath } from "@/lib/public-paths";
import { expenseInputSchema, groupSchema, profileSchema, settlementInputSchema } from "@/lib/validation/schemas";
import { buildExpenseSplits, resolveExpense } from "@/lib/expenses/build";
import { verifySplits } from "@/lib/money";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

describe("env", () => {
  const good = {
    NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "x".repeat(40),
    NEXT_PUBLIC_SITE_URL: "http://localhost:3000/",
  };
  it("accepts valid values and strips the trailing slash", () => {
    expect(parseEnv(good).NEXT_PUBLIC_SITE_URL).toBe("http://localhost:3000");
  });
  it("fails fast naming the variable, without echoing values", () => {
    const secret = "super-secret-value";
    let msg = "";
    try { parseEnv({ ...good, NEXT_PUBLIC_SUPABASE_URL: secret, NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined }); } catch (e) { msg = (e as Error).message; }
    expect(msg).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(msg).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY: is missing");
    expect(msg).toContain(".env.example");
    expect(msg).not.toContain(secret);
  });
  it("falls back to the Vercel URLs when NEXT_PUBLIC_SITE_URL is not set", () => {
    const base = { NEXT_PUBLIC_SUPABASE_URL: good.NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: good.NEXT_PUBLIC_SUPABASE_ANON_KEY };
    const vercel = { VERCEL_PROJECT_PRODUCTION_URL: "paisa.example.app", VERCEL_URL: "paisa-git-x-me.vercel.app" };
    expect(parseEnv({ ...base, ...vercel, VERCEL_ENV: "production" }).NEXT_PUBLIC_SITE_URL).toBe("https://paisa.example.app");
    expect(parseEnv({ ...base, ...vercel, VERCEL_ENV: "preview" }).NEXT_PUBLIC_SITE_URL).toBe("https://paisa-git-x-me.vercel.app");
    expect(parseEnv({ ...base, VERCEL_URL: "only-preview.vercel.app" }).NEXT_PUBLIC_SITE_URL).toBe("https://only-preview.vercel.app");
    expect(parseEnv({ ...base, VERCEL_PROJECT_PRODUCTION_URL: "https://with-scheme.app/" }).NEXT_PUBLIC_SITE_URL).toBe("https://with-scheme.app");
    expect(() => parseEnv({ ...base, VERCEL_URL: "" })).toThrow(/NEXT_PUBLIC_SITE_URL: is missing/);
  });
  it("the explicit NEXT_PUBLIC_SITE_URL overrides the Vercel fallback", () => {
    expect(parseEnv({ ...good, NEXT_PUBLIC_SITE_URL: "https://custom.example", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "other.app" }).NEXT_PUBLIC_SITE_URL)
      .toBe("https://custom.example");
  });
  it("rejects empty and missing", () => {
    expect(() => parseEnv({})).toThrow(/NEXT_PUBLIC_SITE_URL/);
    expect(() => parseEnv({ ...good, NEXT_PUBLIC_SITE_URL: "" })).toThrow();
  });
});

describe("error mapping never leaks internals", () => {
  const leaky = [
    { message: 'duplicate key value violates unique constraint "profiles_username_key"', code: "23505", details: "Key (username)=(asha) already exists." },
    { message: 'new row violates row-level security policy for table "expenses"', code: "42501" },
    { message: 'relation "public.secret" does not exist at character 15', code: "42P01" },
    { message: "JWT eyJhbGciOiJIUzI1NiJ9.abc.def expired", code: "PGRST301" },
    { message: "stack: Error at /app/node_modules/x.js:1:1", code: "XX000" },
    new Error("connection to 10.0.0.5:5432 refused"),
    "plain string", null, undefined, 42,
  ];
  it("outputs only fixed friendly strings", () => {
    for (const e of leaky) {
      const out = toUserMessage(e);
      expect(out).not.toMatch(/relation|constraint|row-level|JWT|eyJ|stack|node_modules|10\.0|23505|SELECT|violates/i);
    }
    expect(toUserMessage(new Error("boom"))).toBe(GENERIC_ERROR);
    expect(toUserMessage(null)).toBe(GENERIC_ERROR);
  });
  it("maps known codes", () => {
    expect(toUserMessage({ message: "PF_BALANCE_NOT_ZERO: settle up before removing this member", code: "P0001" })).toMatch(/unsettled balance/);
    expect(toUserMessage({ message: "PF_SPLIT_SUM: splits (99) do not add up to the amount (100)", code: "P0001" })).toBe("Invalid split amount: the shares must add up to the total.");
    expect(toUserMessage({ message: "PF_EXCEEDS_OWED: x", code: "P0001" })).toMatch(/more than the payer currently owes/);
    expect(toUserMessage({ message: "PF_FORBIDDEN: x", code: "P0001" })).toMatch(/Access denied/);
    expect(toUserMessage({ message: 'violates unique constraint "profiles_username_key"', code: "23505" })).toMatch(/username is taken/);
    expect(toUserMessage({ message: "PF_UNKNOWN_FUTURE_CODE: whatever", code: "P0001" })).toBe(GENERIC_ERROR);
  });
  it("PF text in the DB message is never echoed (numbers in PF_SPLIT_SUM stay hidden)", () => {
    expect(toUserMessage({ message: "PF_SPLIT_SUM: splits (12345) do not add up to the amount (99999)", code: "P0001" })).not.toMatch(/12345|99999/);
  });
  it("auth messages are vague", () => {
    expect(toAuthMessage({ code: "otp_expired", message: "Token has expired or is invalid" })).toBe("That link didn't work. Request a new one.");
    expect(toAuthMessage({ status: 429 })).toMatch(/Too many attempts/);
    expect(toAuthMessage(new Error("User not found in provider X"))).toBe("We couldn't sign you in. Please try again.");
  });
  it("server log keeps only code/pf/name", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    logServerError("test", { message: "PF_FORBIDDEN: row (secret-value) ...", code: "P0001", details: "token=abc" });
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toMatch(/secret-value|token=abc/);
    expect(logged).toContain("PF_FORBIDDEN");
    spy.mockRestore();
  });
  it("server log keeps schema/API error text for debugging", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    logServerError("test", { code: "PGRST202", message: "Could not find the function public.my_analytics", hint: "Perhaps you meant" });
    logServerError("test", { code: "42883", message: "function public.x(uuid) does not exist" });
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain("Could not find the function public.my_analytics");
    expect(logged).toContain("does not exist");
    spy.mockRestore();
  });
});

describe("safeNextPath / public paths", () => {
  it.each([
    ["/groups/1", "/groups/1"], ["/", "/"], ["/a?b=1", "/a?b=1"],
    ["//evil.com", "/"], ["https://evil.com", "/"], ["/\\evil.com", "/"], ["evil", "/"], ["", "/"], [null, "/"],
    ["/ok\n/x", "/"], ["javascript:alert(1)", "/"],
  ])("%j -> %j", (i, o) => expect(safeNextPath(i as string | null)).toBe(o));
  it("public paths", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/callback")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/groups/x")).toBe(false);
    expect(isPublicPath("/loginx")).toBe(false);
    expect(isPublicPath("/authx")).toBe(false);
  });
});

describe("schemas", () => {
  it("profile: normalises username and phone, treats blanks as absent", () => {
    const r = profileSchema.parse({ fullName: "  Asha Rao ", username: " Asha_R ", upiId: "", phone: "98765 43210" });
    expect(r).toEqual({ fullName: "Asha Rao", username: "asha_r", upiId: undefined, phone: "+919876543210" });
    expect(profileSchema.safeParse({ fullName: "A", username: "ab" }).success).toBe(false);
    expect(profileSchema.safeParse({ fullName: "A", username: "abc", upiId: "bad" }).success).toBe(false);
    expect(profileSchema.safeParse({ fullName: "A", username: "abc", phone: "123" }).success).toBe(false);
    expect(profileSchema.safeParse({ fullName: "", username: "abc" }).success).toBe(false);
  });
  it("group: dates and album url", () => {
    expect(groupSchema.safeParse({ name: "Goa", groupType: "trip", startDate: "2026-12-05", endDate: "2026-12-01" }).success).toBe(false);
    expect(groupSchema.safeParse({ name: "Goa", groupType: "trip", photosAlbumUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(groupSchema.safeParse({ name: "Goa", groupType: "trip", photosAlbumUrl: "https://photos.app/x", startDate: "", endDate: "" }).success).toBe(true);
    expect(groupSchema.safeParse({ name: "  ", groupType: "trip" }).success).toBe(false);
    expect(groupSchema.safeParse({ name: "x", groupType: "party" }).success).toBe(false);
  });
  it("expense and settlement inputs", () => {
    const base = { groupId: U1, description: "Dinner", amount: "100", paidBy: U1, category: "food", date: "2026-12-01", method: "equal", participants: [{ userId: U1 }] };
    expect(expenseInputSchema.safeParse(base).success).toBe(true);
    expect(expenseInputSchema.safeParse({ ...base, participants: [] }).success).toBe(false);
    expect(expenseInputSchema.safeParse({ ...base, category: "travel" }).success).toBe(false);
    expect(expenseInputSchema.safeParse({ ...base, groupId: "nope" }).success).toBe(false);
    expect(settlementInputSchema.safeParse({ groupId: U1, paidBy: U1, paidTo: U2, amountPaise: 100 }).success).toBe(true);
    for (const amountPaise of [0, -1, 1.5, NaN]) {
      expect(settlementInputSchema.safeParse({ groupId: U1, paidBy: U1, paidTo: U2, amountPaise }).success).toBe(false);
    }
  });
});

describe("buildExpenseSplits", () => {
  const p2 = [{ userId: U1 }, { userId: U2 }];
  it("equal", () => {
    const r = buildExpenseSplits({ amount: "100", method: "equal", participants: [{ userId: U1 }, { userId: U2 }, { userId: "u3" }] });
    expect(r.ok && r.splits.map((s) => s.amountPaise)).toEqual([3334, 3333, 3333]);
  });
  it("percentage / shares / custom parse text values strictly", () => {
    const pct = buildExpenseSplits({ amount: "1,200.50", method: "percentage", participants: [{ userId: U1, value: "33.33" }, { userId: U2, value: "66.67" }] });
    expect(pct.ok && pct.amountPaise).toBe(120050);
    expect(pct.ok && pct.splits.reduce((a, s) => a + s.amountPaise, 0)).toBe(120050);
    expect(buildExpenseSplits({ amount: "10", method: "shares", participants: [{ userId: U1, value: "1" }, { userId: U2, value: "2" }] }).ok).toBe(true);
    expect(buildExpenseSplits({ amount: "10", method: "custom", participants: [{ userId: U1, value: "4.5" }, { userId: U2, value: "5.50" }] }).ok).toBe(true);
  });
  it("reports clear errors", () => {
    const e = (amount: string, method: "equal" | "percentage" | "shares" | "custom", values: string[]) =>
      buildExpenseSplits({ amount, method, participants: p2.map((p, i) => ({ ...p, value: values[i] })) });
    expect(e("", "equal", [])).toMatchObject({ ok: false, field: "amount" });
    expect(e("0", "equal", [])).toMatchObject({ ok: false, field: "amount" });
    expect(e("1e3", "equal", [])).toMatchObject({ ok: false, field: "amount" });
    expect(e("10", "percentage", ["50", "49.99"])).toMatchObject({ ok: false, field: "participants", message: expect.stringMatching(/100%/) });
    expect(e("10", "percentage", ["50", "abc"])).toMatchObject({ ok: false });
    expect(e("10", "shares", ["1", "0"])).toMatchObject({ ok: false });
    expect(e("10", "shares", ["1", "1.5"])).toMatchObject({ ok: false });
    expect(e("10", "custom", ["4", "5"])).toMatchObject({ ok: false, message: expect.stringMatching(/add up/) });
    expect(e("10", "custom", ["-1", "11"])).toMatchObject({ ok: false });
    expect(buildExpenseSplits({ amount: "10", method: "equal", participants: [{ userId: U1 }, { userId: U1 }] })).toMatchObject({ ok: false });
  });
});

import { formatDate, todayIST } from "@/lib/format";
describe("format helpers", () => {
  it("formatDate has no timezone shift", () => {
    expect(formatDate("2026-11-30")).toBe("30 Nov 2026");
    expect(formatDate("2026-01-05")).toBe("5 Jan 2026");
    expect(formatDate("garbage")).toBe("garbage");
  });
  it("todayIST uses India time", () => {
    expect(todayIST(new Date("2026-12-01T20:00:00Z"))).toBe("2026-12-02"); // 01:30 IST next day
    expect(todayIST(new Date("2026-12-01T10:00:00Z"))).toBe("2026-12-01");
  });
});

describe("personal ('Just me') expenses", () => {
  const base = { paidBy: U2, method: "percentage" as const, participants: [{ userId: U2, value: "50" }, { userId: U1, value: "50" }] };
  it("shared input passes through untouched", () => {
    expect(resolveExpense({ ...base, personal: false }, U1)).toEqual({ paidBy: U2, method: "percentage", dbMethod: "percentage", participants: base.participants });
    expect(resolveExpense(base, U1).dbMethod).toBe("percentage");
  });
  it("ignores whatever payer, method and participants the client sent", () => {
    expect(resolveExpense({ ...base, personal: true }, U1)).toEqual({
      paidBy: U1, method: "equal", dbMethod: "personal", participants: [{ userId: U1 }],
    });
  });
  it("produces one split for the full amount, valid for the verifier", () => {
    const r = resolveExpense({ ...base, personal: true }, U1);
    const built = buildExpenseSplits({ amount: "1,234.50", method: r.method, participants: r.participants });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.splits).toEqual([{ userId: U1, amountPaise: 123450, inputValue: null }]);
    expect(verifySplits(r.method, built.amountPaise, built.splits)).toBeNull();
  });
  it("the input schema accepts the personal flag and rejects non-booleans", () => {
    const input = { groupId: U1, description: "Souvenir", amount: "10", paidBy: U1, category: "shopping", date: "2026-12-01", method: "equal", participants: [{ userId: U1 }] };
    expect(expenseInputSchema.safeParse({ ...input, personal: true }).success).toBe(true);
    expect(expenseInputSchema.safeParse({ ...input, personal: "yes" }).success).toBe(false);
  });
  it("PF_PERSONAL maps to a friendly message", () => {
    expect(toUserMessage({ message: "PF_PERSONAL: a personal expense is paid by you", code: "P0001" })).toMatch(/personal expense/i);
  });
});

describe("profile save errors", () => {
  it("map to friendly messages", () => {
    expect(toUserMessage({ message: "PF_USERNAME_TAKEN: that username is taken", code: "P0001" })).toBe("That username is taken. Try another.");
    expect(toUserMessage({ message: "PF_PROFILE_SAVE: profile was not saved", code: "P0001" })).toMatch(/couldn't save your profile/i);
    expect(toUserMessage({ message: "PF_USERNAME_INVALID: x", code: "P0001" })).toMatch(/3 to 20/);
  });
});
