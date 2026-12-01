/**
 * Turns raw form input into concrete splits. Used by the form (live preview) and by the server
 * action (which recomputes everything and never trusts client-computed amounts).
 */
import { computeSplit, parsePercentToBp, parseRupees, MAX_SHARES_PER_PERSON, type SplitLine, type SplitMethod, type SplitRequest } from "@/lib/money";

export interface BuildInput {
  amount: string;
  method: SplitMethod;
  participants: { userId: string; value?: string }[];
}

export type BuildResult =
  | { ok: true; amountPaise: number; splits: SplitLine[] }
  | { ok: false; message: string; field: "amount" | "participants" };

export function buildExpenseSplits(input: BuildInput): BuildResult {
  const amt = parseRupees(input.amount);
  if (!amt.ok) return { ok: false, field: "amount", message: amt.message };
  if (amt.paise <= 0) return { ok: false, field: "amount", message: "Enter an amount greater than zero." };
  const total = amt.paise;

  let req: SplitRequest;
  switch (input.method) {
    case "equal":
      req = { method: "equal", totalPaise: total, participants: input.participants.map((p) => ({ userId: p.userId })) };
      break;
    case "percentage": {
      const parts = [];
      for (const p of input.participants) {
        const bp = parsePercentToBp(p.value ?? "");
        if (!bp.ok) return { ok: false, field: "participants", message: bp.message };
        parts.push({ userId: p.userId, bp: bp.bp });
      }
      req = { method: "percentage", totalPaise: total, participants: parts };
      break;
    }
    case "shares": {
      const parts = [];
      for (const p of input.participants) {
        const raw = (p.value ?? "").trim();
        if (!/^\d{1,4}$/.test(raw)) {
          return { ok: false, field: "participants", message: `Shares must be whole numbers from 1 to ${MAX_SHARES_PER_PERSON}.` };
        }
        parts.push({ userId: p.userId, shares: Number(raw) });
      }
      req = { method: "shares", totalPaise: total, participants: parts };
      break;
    }
    case "custom": {
      const parts = [];
      for (const p of input.participants) {
        const v = parseRupees(p.value ?? "");
        if (!v.ok) return { ok: false, field: "participants", message: v.message };
        parts.push({ userId: p.userId, amountPaise: v.paise });
      }
      req = { method: "custom", totalPaise: total, participants: parts };
      break;
    }
  }
  const out = computeSplit(req);
  if (!out.ok) return { ok: false, field: out.code === "INVALID_AMOUNT" ? "amount" : "participants", message: out.message };
  return { ok: true, amountPaise: total, splits: out.splits };
}

export interface ResolveInput {
  personal?: boolean;
  paidBy: string;
  method: SplitMethod;
  participants: { userId: string; value?: string }[];
}
export interface ResolvedExpense {
  paidBy: string;
  method: SplitMethod; // method used to compute the split lines
  dbMethod: SplitMethod | "personal"; // value stored in expenses.split_method
  participants: { userId: string; value?: string }[];
}

/**
 * "Just me" expenses ignore whatever the client sent for payer, method and participants: the payer and
 * the single participant are the signed-in user, and the split is one equal line for the full amount.
 */
export function resolveExpense(input: ResolveInput, currentUserId: string): ResolvedExpense {
  if (input.personal) {
    return { paidBy: currentUserId, method: "equal", dbMethod: "personal", participants: [{ userId: currentUserId }] };
  }
  return { paidBy: input.paidBy, method: input.method, dbMethod: input.method, participants: input.participants };
}
