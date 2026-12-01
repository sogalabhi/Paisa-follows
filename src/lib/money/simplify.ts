/**
 * Debt simplification: greedy matching of the largest debtor with the largest creditor.
 * Deterministic (ties broken by user id), integer paise only, at most n-1 transfers where
 * n is the number of members with a non-zero net. Not guaranteed minimal (that is NP-hard),
 * but every balance ends at exactly zero.
 */
export interface Transfer {
  from: string;
  to: string;
  amountPaise: number;
}

function cmpId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function simplifyDebts(nets: { userId: string; net: number }[]): Transfer[] {
  let total = 0;
  for (const n of nets) {
    if (!Number.isSafeInteger(n.net)) throw new RangeError("net must be a safe integer");
    total += n.net;
  }
  if (total !== 0) throw new Error("UNBALANCED: nets do not sum to zero");

  const debtors = nets.filter((n) => n.net < 0).map((n) => ({ id: n.userId, amt: -n.net }));
  const creditors = nets.filter((n) => n.net > 0).map((n) => ({ id: n.userId, amt: n.net }));
  const pickMax = (xs: { id: string; amt: number }[]) => {
    let best = -1;
    for (let i = 0; i < xs.length; i++) {
      if (xs[i].amt === 0) continue;
      if (best === -1 || xs[i].amt > xs[best].amt || (xs[i].amt === xs[best].amt && cmpId(xs[i].id, xs[best].id) < 0)) {
        best = i;
      }
    }
    return best;
  };

  const out: Transfer[] = [];
  for (;;) {
    const d = pickMax(debtors);
    const c = pickMax(creditors);
    if (d === -1 || c === -1) break;
    const amt = Math.min(debtors[d].amt, creditors[c].amt);
    out.push({ from: debtors[d].id, to: creditors[c].id, amountPaise: amt });
    debtors[d].amt -= amt;
    creditors[c].amt -= amt;
  }
  return out;
}
