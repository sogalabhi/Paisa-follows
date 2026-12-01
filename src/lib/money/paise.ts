/**
 * Paise (integer) parsing and formatting. No floats anywhere in this file:
 * all arithmetic is on safe integers, strings, or BigInt.
 */

/** Largest single expense/settlement: Rs 100 crore, in paise. Mirrors the DB check. */
export const MAX_AMOUNT_PAISE = 100_000_000_000;

export type ParseErrorCode =
  | "EMPTY"
  | "NEGATIVE"
  | "TOO_MANY_DECIMALS"
  | "TOO_LARGE"
  | "INVALID";

export type ParsePaiseResult =
  | { ok: true; paise: number }
  | { ok: false; code: ParseErrorCode; message: string };

const ERR: Record<ParseErrorCode, string> = {
  EMPTY: "Enter an amount.",
  NEGATIVE: "Amount cannot be negative.",
  TOO_MANY_DECIMALS: "Use at most 2 decimal places.",
  TOO_LARGE: "That amount is too large.",
  INVALID: "Enter a valid amount, like 1200 or 1,200.50.",
};

function fail(code: ParseErrorCode): ParsePaiseResult {
  return { ok: false, code, message: ERR[code] };
}

// Integer part: plain digits, western grouping (1,200,000) or Indian grouping (12,00,000).
const RUPEES_RE = /^(\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.(\d{1,2}))?$/;

/**
 * Strictly parse a rupee string into integer paise.
 * Accepts: "1200", "1200.5", "1,200.50", "12,00,000", "₹ 99.99", "0".
 * Rejects: empty, negatives, "+", NaN, Infinity, exponents, >2 decimals, ".5", "5.", stray commas.
 * Zero is accepted here; callers decide whether zero is allowed.
 */
export function parseRupees(input: unknown): ParsePaiseResult {
  if (typeof input !== "string") return fail("INVALID");
  let s = input.trim();
  if (s.startsWith("₹")) s = s.slice(1).trim();
  if (s === "") return fail("EMPTY");
  if (s.startsWith("-")) return fail("NEGATIVE");
  if (/^\d[\d,]*\.\d{3,}$/.test(s)) return fail("TOO_MANY_DECIMALS");
  const m = RUPEES_RE.exec(s);
  if (!m) return fail("INVALID");
  const intDigits = m[1].replace(/,/g, "").replace(/^0+(?=\d)/, "");
  const frac = (m[2] ?? "").padEnd(2, "0");
  if (intDigits.length > 12) return fail("TOO_LARGE");
  const paise = Number(intDigits) * 100 + Number(frac);
  if (!Number.isSafeInteger(paise) || paise > MAX_AMOUNT_PAISE) return fail("TOO_LARGE");
  return { ok: true, paise };
}

/** Group a non-negative integer digit string the Indian way: 1234567 -> "12,34,567". */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  let rest = digits.slice(0, -3);
  const parts: string[] = [];
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest.length) parts.unshift(rest);
  return `${parts.join(",")},${last3}`;
}

function assertPaise(paise: number): void {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError("paise must be a safe integer");
  }
}

function splitPaise(abs: number): { rupees: string; paise: number } {
  const paise = abs % 100; // exact for integers
  const rupees = (abs - paise) / 100; // exact: abs - paise is divisible by 100
  return { rupees: String(rupees), paise };
}

export interface FormatOptions {
  /** Omit ".00" when there are no paise (used for headlines like "You owe ₹450"). */
  hideZeroPaise?: boolean;
  /** Prefix "+" for positive amounts (balance tables). */
  plusSign?: boolean;
}

/** Format integer paise as "₹1,200.50" with Indian grouping; negatives as "-₹450.00". */
export function formatPaise(paise: number, opts: FormatOptions = {}): string {
  assertPaise(paise);
  const abs = Math.abs(paise);
  const { rupees, paise: p } = splitPaise(abs);
  const sign = paise < 0 ? "-" : opts.plusSign && paise > 0 ? "+" : "";
  const frac = opts.hideZeroPaise && p === 0 ? "" : `.${String(p).padStart(2, "0")}`;
  return `${sign}₹${groupIndian(rupees)}${frac}`;
}

/** Plain editable string for form inputs: 120050 -> "1200.50", 120000 -> "1200". */
export function paiseToInput(paise: number): string {
  assertPaise(paise);
  if (paise < 0) throw new RangeError("paise must be non-negative");
  const { rupees, paise: p } = splitPaise(paise);
  return p === 0 ? rupees : `${rupees}.${String(p).padStart(2, "0")}`;
}

// ---- percentages in basis points (1% = 100 bp) ----

export type ParseBpResult =
  | { ok: true; bp: number }
  | { ok: false; message: string };

/** Parse "33.33" into 3333 basis points. 0..100 with at most 2 decimals. */
export function parsePercentToBp(input: unknown): ParseBpResult {
  if (typeof input !== "string") return { ok: false, message: "Enter a percentage." };
  const s = input.trim().replace(/%$/, "").trim();
  if (s === "") return { ok: false, message: "Enter a percentage." };
  if (s.startsWith("-")) return { ok: false, message: "Percentage cannot be negative." };
  if (/^\d+\.\d{3,}$/.test(s)) return { ok: false, message: "Use at most 2 decimal places." };
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return { ok: false, message: "Enter a valid percentage, like 25 or 33.33." };
  const bp = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (bp > 10000) return { ok: false, message: "Percentage cannot be more than 100." };
  return { ok: true, bp };
}

/** 3333 -> "33.33", 5000 -> "50", 1250 -> "12.5". */
export function bpToPercentString(bp: number): string {
  assertPaise(bp);
  const frac = bp % 100;
  const whole = (bp - frac) / 100;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(2, "0").replace(/0$/, "")}`;
}
