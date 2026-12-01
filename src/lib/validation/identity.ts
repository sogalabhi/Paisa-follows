/** Identity validators, shared by forms, server actions and tests. Mirror the DB checks. */

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
export const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
export const PHONE_RE = /^\+91[6-9][0-9]{9}$/;

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

export function isValidUsername(input: string): boolean {
  return USERNAME_RE.test(input);
}

export function isValidUpiId(input: string): boolean {
  return UPI_RE.test(input);
}

/**
 * Normalise an Indian mobile number to +91XXXXXXXXXX, or return null if invalid.
 * Accepts "9876543210", "+91 98765 43210", "91-9876543210", "09876543210".
 */
export function normalizeIndianPhone(input: string): string | null {
  const s = input.trim();
  if (!/^[+\d\s-]+$/.test(s)) return null;
  const hadPlus = s.startsWith("+");
  if (s.indexOf("+") > 0 || s.lastIndexOf("+") > 0) return null;
  let d = s.replace(/[\s+-]/g, "");
  if (hadPlus) {
    if (!d.startsWith("91")) return null;
    d = d.slice(2);
  } else if (d.length === 12 && d.startsWith("91")) {
    d = d.slice(2);
  } else if (d.length === 11 && d.startsWith("0")) {
    d = d.slice(1);
  }
  const out = `+91${d}`;
  return PHONE_RE.test(out) ? out : null;
}
