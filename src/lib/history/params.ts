/**
 * Shared URL-parameter parsing for history, analytics and export. Every parameter is validated on its own:
 * a bad value is ignored (treated as "not set"), never an error, and never reaches the database.
 */
import { z } from "zod";
import { parseRupees, paiseToInput } from "@/lib/money";
import { EXPENSE_CATEGORIES, SPLIT_METHODS, type ExpenseCategory } from "@/lib/validation/schemas";

export type RawParams = Record<string, string | string[] | undefined>;

/** First value of a (possibly repeated) param, or undefined. */
export function first(raw: RawParams, key: string): string | undefined {
  const v = raw[key];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" ? s : undefined;
}

export function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1970 || y > 2200) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const uuid = z.uuid();
const category = z.enum(EXPENSE_CATEGORIES);
const method = z.enum(SPLIT_METHODS);

export function dateParam(raw: RawParams, key: string): string | undefined {
  const v = first(raw, key)?.trim();
  return v && isRealDate(v) ? v : undefined;
}
export function uuidParam(raw: RawParams, key: string): string | undefined {
  const r = uuid.safeParse(first(raw, key)?.trim());
  return r.success ? r.data.toLowerCase() : undefined;
}
export function categoryParam(raw: RawParams, key = "category"): ExpenseCategory | undefined {
  const r = category.safeParse(first(raw, key)?.trim());
  return r.success ? r.data : undefined;
}
export function methodParam(raw: RawParams, key = "method") {
  const r = method.safeParse(first(raw, key)?.trim());
  return r.success ? r.data : undefined;
}
/** Rupee string -> integer paise (never a float). Invalid, negative or over-limit values are ignored. */
export function rupeesParam(raw: RawParams, key: string): number | undefined {
  const v = first(raw, key);
  if (v === undefined || v.trim() === "") return undefined;
  const r = parseRupees(v);
  return r.ok ? r.paise : undefined;
}
/** Free text: trimmed, at most 100 characters; longer or empty input is ignored. */
export function textParam(raw: RawParams, key: string, max = 100): string | undefined {
  const v = first(raw, key)?.trim();
  if (!v || v.length > max) return undefined;
  // control characters have no place in a search box
  return /[\u0000-\u001f\u007f]/.test(v) ? undefined : v;
}

/** If both ends of a range are set but reversed, swap them. */
export function orderedRange<T extends string | number>(a: T | undefined, b: T | undefined): [T | undefined, T | undefined] {
  return a !== undefined && b !== undefined && a > b ? [b, a] : [a, b];
}

export { paiseToInput };
