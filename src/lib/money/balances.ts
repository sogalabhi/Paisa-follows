/**
 * Balance computation (executable specification of SQL private.group_balances_core).
 *
 *   paid     = sum of live expenses paid by u
 *   owed     = sum of u's splits on live expenses
 *   sent     = sum of settlements paid by u
 *   received = sum of settlements paid to u
 *   net      = paid - owed + sent - received
 *
 * net > 0: u is owed money. net < 0: u owes money. Sum of net over members is 0.
 */
export interface BalanceExpense {
  paidBy: string;
  amountPaise: number;
  deleted?: boolean;
  splits: { userId: string; amountPaise: number }[];
}
export interface BalanceSettlement {
  paidBy: string;
  paidTo: string;
  amountPaise: number;
}
export interface MemberBalance {
  userId: string;
  paid: number;
  owed: number;
  sent: number;
  received: number;
  net: number;
}

export function computeBalances(
  memberIds: string[],
  expenses: BalanceExpense[],
  settlements: BalanceSettlement[],
): MemberBalance[] {
  const rows = new Map<string, MemberBalance>();
  for (const id of memberIds) {
    rows.set(id, { userId: id, paid: 0, owed: 0, sent: 0, received: 0, net: 0 });
  }
  const get = (id: string): MemberBalance => {
    const r = rows.get(id);
    if (!r) throw new Error(`unknown member ${id}`);
    return r;
  };
  for (const e of expenses) {
    if (e.deleted) continue;
    get(e.paidBy).paid += e.amountPaise;
    for (const s of e.splits) get(s.userId).owed += s.amountPaise;
  }
  for (const s of settlements) {
    get(s.paidBy).sent += s.amountPaise;
    get(s.paidTo).received += s.amountPaise;
  }
  const out = [...rows.values()];
  for (const r of out) r.net = r.paid - r.owed + r.sent - r.received;
  return out;
}

export function sumNets(rows: { net: number }[]): number {
  return rows.reduce((a, r) => a + r.net, 0);
}
