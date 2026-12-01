import { describe, expect, it } from "vitest";
import { isValidUpiId, isValidUsername, normalizeIndianPhone, normalizeUsername } from "@/lib/validation/identity";

describe("username", () => {
  it.each(["abc", "a_b_c", "user_123", "a".repeat(20), "000"])("valid %s", (u) => expect(isValidUsername(u)).toBe(true));
  it.each(["ab", "a".repeat(21), "Abc", "a-b", "a b", "a.b", "", "ábc", "abc\n"])("invalid %j", (u) => expect(isValidUsername(u)).toBe(false));
  it("normalizes", () => expect(normalizeUsername("  Rahul_S ")).toBe("rahul_s"));
});

describe("upi", () => {
  it.each(["rahul@okhdfcbank", "a.b-c_d@ybl", "9876543210@paytm", "ab@cd", "Name123@OkIcici"])("valid %s", (u) => expect(isValidUpiId(u)).toBe(true));
  it.each(["", "a@b", "@ybl", "rahul@", "rahul@@ybl", "r@ahul@ybl", "rahul@ybl1", "rah ul@ybl", "rahul@ybl\n", "a@b.c", "x@" + "a".repeat(65), "a".repeat(257) + "@ybl"])("invalid %j", (u) => expect(isValidUpiId(u)).toBe(false));
});

describe("phone", () => {
  it.each([
    ["9876543210", "+919876543210"], ["+919876543210", "+919876543210"], ["+91 98765 43210", "+919876543210"],
    ["91-9876543210", "+919876543210"], ["919876543210", "+919876543210"], ["09876543210", "+919876543210"],
    ["6000000000", "+916000000000"],
  ])("%s -> %s", (i, o) => expect(normalizeIndianPhone(i)).toBe(o));
  it.each(["", "12345", "5876543210", "98765432100", "+449876543210", "98765-4321a", "++919876543210", "9876 543 21", "+91+9876543210", "abc"])(
    "invalid %j", (i) => expect(normalizeIndianPhone(i)).toBeNull());
});
