/**
 * Split algorithms. Pure functions on integer paise. Intermediate products use BigInt
 * because total * weight can exceed 2^53.
 *
 * Every method guarantees: sum(splits) == total, every split >= 0, >= 1 participant,
 * no duplicate participants. Participant order is the order given and breaks ties.
 */
import { MAX_AMOUNT_PAISE } from "./paise";

export type SplitMethod = "equal" | "percentage" | "shares" | "custom";

export const MAX_PARTICIPANTS = 100;
export const MAX_SHARES_PER_PERSON = 1000;
export const TOTAL_BASIS_POINTS = 10000;

export type SplitErrorCode =
  | "INVALID_AMOUNT"
  | "NO_PARTICIPANTS"
  | "TOO_MANY_PARTICIPANTS"
  | "DUPLICATE_PARTICIPANT"
  | "INVALID_VALUE"
  | "PERCENT_TOTAL"
  | "INVALID_SHARES"
  | "CUSTOM_TOTAL";

export interface SplitLine {
  userId: string;
  amountPaise: number;
  /** basis points (percentage), share count (shares), paise (custom), null (equal). */
  inputValue: number | null;
}

export type SplitOutcome =
  | { ok: true; splits: SplitLine[] }
  | { ok: false; code: SplitErrorCode; message: string };

function err(code: SplitErrorCode, message: string): SplitOutcome {
  return { ok: false, code, message };
}

function commonChecks(total: number, userIds: string[]): SplitOutcome | null {
  if (!Number.isSafeInteger(total) || total <= 0 || total > MAX_AMOUNT_PAISE) {
    return err("INVALID_AMOUNT", "Enter an amount greater than zero.");
  }
  if (userIds.length === 0) return err("NO_PARTICIPANTS", "Pick at least one person to split with.");
  if (userIds.length > MAX_PARTICIPANTS) {
    return err("TOO_MANY_PARTICIPANTS", `You can split between at most ${MAX_PARTICIPANTS} people.`);
  }
  if (new Set(userIds).size !== userIds.length) {
    return err("DUPLICATE_PARTICIPANT", "Each person can appear only once.");
  }
  return null;
}

/**
 * Largest-remainder allocation of `total` over integer `weights` (sum > 0).
 * base_i = floor(total*w_i/W); the leftover paise go one each to the largest remainders,
 * ties broken by lower index. Guarantees sum == total and amount_i in {floor, floor+1}.
 */
export function largestRemainder(total: number, weights: number[]): number[] {
  const T = BigInt(total);
  const ws = weights.map((w) => BigInt(w));
  const W = ws.reduce((a, b) => a + b, 0n);
  if (W <= 0n) throw new RangeError("weights must sum to a positive number");
  const base = ws.map((w) => (T * w) / W);
  const rem = ws.map((w) => (T * w) % W);
  let left = T - base.reduce((a, b) => a + b, 0n);
  const order = ws.map((_, i) => i).sort((a, b) => {
    if (rem[a] === rem[b]) return a - b;
    return rem[a] > rem[b] ? -1 : 1;
  });
  for (const i of order) {
    if (left <= 0n) break;
    base[i] += 1n;
    left -= 1n;
  }
  return base.map((b) => Number(b));
}

export function splitEqual(totalPaise: number, userIds: string[]): SplitOutcome {
  const bad = commonChecks(totalPaise, userIds);
  if (bad) return bad;
  const amounts = largestRemainder(totalPaise, userIds.map(() => 1));
  return {
    ok: true,
    splits: userIds.map((userId, i) => ({ userId, amountPaise: amounts[i], inputValue: null })),
  };
}

export function splitByPercentage(
  totalPaise: number,
  entries: { userId: string; bp: number }[],
): SplitOutcome {
  const bad = commonChecks(totalPaise, entries.map((e) => e.userId));
  if (bad) return bad;
  for (const e of entries) {
    if (!Number.isSafeInteger(e.bp) || e.bp < 0 || e.bp > TOTAL_BASIS_POINTS) {
      return err("INVALID_VALUE", "Percentages must be between 0 and 100.");
    }
  }
  const sum = entries.reduce((a, e) => a + e.bp, 0);
  if (sum !== TOTAL_BASIS_POINTS) {
    return err("PERCENT_TOTAL", "Percentages must add up to exactly 100%.");
  }
  const amounts = largestRemainder(totalPaise, entries.map((e) => e.bp));
  return {
    ok: true,
    splits: entries.map((e, i) => ({ userId: e.userId, amountPaise: amounts[i], inputValue: e.bp })),
  };
}

export function splitByShares(
  totalPaise: number,
  entries: { userId: string; shares: number }[],
): SplitOutcome {
  const bad = commonChecks(totalPaise, entries.map((e) => e.userId));
  if (bad) return bad;
  for (const e of entries) {
    if (!Number.isSafeInteger(e.shares) || e.shares < 1 || e.shares > MAX_SHARES_PER_PERSON) {
      return err("INVALID_SHARES", `Shares must be whole numbers from 1 to ${MAX_SHARES_PER_PERSON}.`);
    }
  }
  const amounts = largestRemainder(totalPaise, entries.map((e) => e.shares));
  return {
    ok: true,
    splits: entries.map((e, i) => ({ userId: e.userId, amountPaise: amounts[i], inputValue: e.shares })),
  };
}

export function splitCustom(
  totalPaise: number,
  entries: { userId: string; amountPaise: number }[],
): SplitOutcome {
  const bad = commonChecks(totalPaise, entries.map((e) => e.userId));
  if (bad) return bad;
  for (const e of entries) {
    if (!Number.isSafeInteger(e.amountPaise) || e.amountPaise < 0 || e.amountPaise > MAX_AMOUNT_PAISE) {
      return err("INVALID_VALUE", "Amounts cannot be negative.");
    }
  }
  const sum = entries.reduce((a, e) => a + e.amountPaise, 0);
  if (sum !== totalPaise) {
    return err("CUSTOM_TOTAL", "The amounts must add up to the total.");
  }
  return {
    ok: true,
    splits: entries.map((e) => ({ userId: e.userId, amountPaise: e.amountPaise, inputValue: e.amountPaise })),
  };
}

export type SplitRequest =
  | { method: "equal"; totalPaise: number; participants: { userId: string }[] }
  | { method: "percentage"; totalPaise: number; participants: { userId: string; bp: number }[] }
  | { method: "shares"; totalPaise: number; participants: { userId: string; shares: number }[] }
  | { method: "custom"; totalPaise: number; participants: { userId: string; amountPaise: number }[] };

export function computeSplit(req: SplitRequest): SplitOutcome {
  switch (req.method) {
    case "equal":
      return splitEqual(req.totalPaise, req.participants.map((p) => p.userId));
    case "percentage":
      return splitByPercentage(req.totalPaise, req.participants);
    case "shares":
      return splitByShares(req.totalPaise, req.participants);
    case "custom":
      return splitCustom(req.totalPaise, req.participants);
  }
}

/**
 * TypeScript mirror of the database predicate (private.validate_splits). Returns an error
 * message or null. Used to assert in tests that TS output satisfies what the DB demands,
 * and as a last client-side check before calling the RPC.
 */
export function verifySplits(
  method: SplitMethod,
  totalPaise: number,
  splits: SplitLine[],
): string | null {
  const common = commonChecks(totalPaise, splits.map((s) => s.userId));
  if (common && !common.ok) return common.message;
  let sum = 0;
  for (const s of splits) {
    if (!Number.isSafeInteger(s.amountPaise) || s.amountPaise < 0) return "negative split";
    sum += s.amountPaise;
  }
  if (sum !== totalPaise) return "splits do not add up to the total";
  const T = BigInt(totalPaise);
  if (method === "equal") {
    const amts = splits.map((s) => s.amountPaise);
    if (Math.max(...amts) - Math.min(...amts) > 1) return "equal split is uneven";
    return null;
  }
  if (method === "custom") {
    return splits.every((s) => s.inputValue === s.amountPaise) ? null : "custom input mismatch";
  }
  const inputs = splits.map((s) => s.inputValue);
  if (inputs.some((v) => v === null || !Number.isSafeInteger(v) || v < 0)) return "missing input values";
  const vs = inputs.map((v) => BigInt(v as number));
  const W = vs.reduce((a, b) => a + b, 0n);
  if (method === "percentage" && W !== BigInt(TOTAL_BASIS_POINTS)) return "percentages do not total 100";
  if (method === "shares" && vs.some((v) => v < 1n)) return "shares must be positive";
  if (W <= 0n) return "zero weights";
  for (let i = 0; i < splits.length; i++) {
    const diff = BigInt(splits[i].amountPaise) * W - T * vs[i];
    if ((diff < 0n ? -diff : diff) >= W) return "split is not proportional to its input";
  }
  return null;
}
