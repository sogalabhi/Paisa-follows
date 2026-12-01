import { describe, expect, it } from "vitest";
import {
  computeBalances, computeSplit, simplifyDebts, sumNets, splitEqual,
  type BalanceExpense, type BalanceSettlement, type SplitRequest, type Transfer,
} from "@/lib/money";
import { rng, type Rng } from "./helpers";

const net = (rows: ReturnType<typeof computeBalances>, id: string) => rows.find((r) => r.userId === id)!.net;

describe("computeBalances", () => {
  it("SRS table: A paid 2000 owes 800 => +1200", () => {
    const expenses: BalanceExpense[] = [
      { paidBy: "A", amountPaise: 200000, splits: [
        { userId: "A", amountPaise: 80000 }, { userId: "B", amountPaise: 60000 }, { userId: "C", amountPaise: 60000 } ] },
    ];
    const rows = computeBalances(["A", "B", "C"], expenses, []);
    expect(net(rows, "A")).toBe(200000 - 80000);
    expect(net(rows, "B")).toBe(-60000);
    expect(sumNets(rows)).toBe(0);
  });

  it("sign convention: settlement from debtor to creditor moves both toward zero", () => {
    const e: BalanceExpense[] = [{ paidBy: "A", amountPaise: 1000, splits: [
      { userId: "A", amountPaise: 500 }, { userId: "B", amountPaise: 500 } ] }];
    expect(net(computeBalances(["A", "B"], e, []), "B")).toBe(-500);
    const rows = computeBalances(["A", "B"], e, [{ paidBy: "B", paidTo: "A", amountPaise: 500 }]);
    expect(net(rows, "A")).toBe(0);
    expect(net(rows, "B")).toBe(0);
    const part = computeBalances(["A", "B"], e, [{ paidBy: "B", paidTo: "A", amountPaise: 200 }]);
    expect(net(part, "B")).toBe(-300);
    expect(net(part, "A")).toBe(300);
  });

  it("ignores deleted expenses", () => {
    const e: BalanceExpense[] = [{ paidBy: "A", amountPaise: 1000, deleted: true, splits: [
      { userId: "A", amountPaise: 500 }, { userId: "B", amountPaise: 500 } ] }];
    expect(computeBalances(["A", "B"], e, []).every((r) => r.net === 0)).toBe(true);
  });

  it("throws for unknown users", () => {
    expect(() => computeBalances(["A"], [{ paidBy: "Z", amountPaise: 1, splits: [{ userId: "A", amountPaise: 1 }] }], [])).toThrow();
  });
});

describe("simplifyDebts", () => {
  it("SRS settlement example", () => {
    // B is owed 700, A owes 500, C owes 200
    const t = simplifyDebts([
      { userId: "A", net: -50000 }, { userId: "B", net: 70000 }, { userId: "C", net: -20000 },
    ]);
    expect(t).toEqual([
      { from: "A", to: "B", amountPaise: 50000 },
      { from: "C", to: "B", amountPaise: 20000 },
    ]);
  });
  it("empty and all-zero", () => {
    expect(simplifyDebts([])).toEqual([]);
    expect(simplifyDebts([{ userId: "A", net: 0 }, { userId: "B", net: 0 }])).toEqual([]);
  });
  it("throws if nets do not sum to zero", () => {
    expect(() => simplifyDebts([{ userId: "A", net: -1 }, { userId: "B", net: 2 }])).toThrow(/UNBALANCED/);
  });
  it("deterministic regardless of input order; ties by user id", () => {
    const nets = [
      { userId: "d", net: -100 }, { userId: "c", net: -100 }, { userId: "b", net: 100 }, { userId: "a", net: 100 },
    ];
    const t = simplifyDebts(nets);
    expect(t).toEqual([
      { from: "c", to: "a", amountPaise: 100 },
      { from: "d", to: "b", amountPaise: 100 },
    ]);
    expect(simplifyDebts([...nets].reverse())).toEqual(t);
  });
  it("chain collapses (A owes B 100, B owes C 100 => A pays C)", () => {
    expect(simplifyDebts([{ userId: "A", net: -100 }, { userId: "B", net: 0 }, { userId: "C", net: 100 }]))
      .toEqual([{ from: "A", to: "C", amountPaise: 100 }]);
  });
});

function randomGroup(r: Rng) {
  const n = r.int(2, 9);
  const members = Array.from({ length: n }, (_, i) => `m${String(i).padStart(2, "0")}`);
  const expenses: BalanceExpense[] = [];
  const methods = ["equal", "percentage", "shares", "custom"] as const;
  for (let i = 0, k = r.int(0, 25); i < k; i++) {
    const total = r.int(1, 2_000_000);
    const parts = r.shuffle(members).slice(0, r.int(1, n));
    const method = r.pick([...methods]);
    let req: SplitRequest;
    if (method === "equal") req = { method, totalPaise: total, participants: parts.map((userId) => ({ userId })) };
    else if (method === "shares") req = { method, totalPaise: total, participants: parts.map((userId) => ({ userId, shares: r.int(1, 9) })) };
    else if (method === "percentage") {
      const cuts = Array.from({ length: parts.length - 1 }, () => r.int(0, 10000)).sort((a, b) => a - b);
      const all = [...cuts, 10000];
      req = { method, totalPaise: total, participants: parts.map((userId, j) => ({ userId, bp: all[j] - (j ? all[j - 1] : 0) })) };
    } else {
      const base = splitEqual(total, parts);
      if (!base.ok) throw new Error("setup");
      // shift paise between the first two entries to make it genuinely uneven
      const amts = base.splits.map((s) => s.amountPaise);
      if (amts.length > 1) { const d = Math.min(amts[0], r.int(0, 1000)); amts[0] -= d; amts[1] += d; }
      req = { method, totalPaise: total, participants: parts.map((userId, j) => ({ userId, amountPaise: amts[j] })) };
    }
    const out = computeSplit(req);
    if (!out.ok) throw new Error(`setup failed ${out.code}`);
    expenses.push({
      paidBy: r.pick(members), amountPaise: total, deleted: r.next() < 0.15,
      splits: out.splits.map((s) => ({ userId: s.userId, amountPaise: s.amountPaise })),
    });
  }
  return { members, expenses };
}

describe("property: balances + simplification", () => {
  it("nets sum to 0; transfers <= n-1; applying transfers zeroes all balances; incl. settlements", () => {
    const r = rng(2024);
    for (let iter = 0; iter < 1500; iter++) {
      const { members, expenses } = randomGroup(r);
      let settlements: BalanceSettlement[] = [];
      let rows = computeBalances(members, expenses, settlements);
      expect(sumNets(rows)).toBe(0);

      // record a few valid settlements (payer owes, amount <= owed), as the RPC would
      for (let s = 0; s < r.int(0, 4); s++) {
        const debtors = rows.filter((x) => x.net < 0);
        if (!debtors.length) break;
        const payer = r.pick(debtors);
        const payee = r.pick(members.filter((m) => m !== payer.userId));
        const amount = r.int(1, -payer.net);
        settlements = [...settlements, { paidBy: payer.userId, paidTo: payee, amountPaise: amount }];
        rows = computeBalances(members, expenses, settlements);
        expect(sumNets(rows)).toBe(0);
      }

      const nets = rows.map((x) => ({ userId: x.userId, net: x.net }));
      const transfers: Transfer[] = simplifyDebts(nets);
      const nonZero = nets.filter((x) => x.net !== 0).length;
      expect(transfers.length).toBeLessThanOrEqual(Math.max(0, nonZero - 1));
      expect(transfers.every((t) => t.amountPaise > 0 && t.from !== t.to)).toBe(true);

      const after = computeBalances(members, expenses, [
        ...settlements,
        ...transfers.map((t) => ({ paidBy: t.from, paidTo: t.to, amountPaise: t.amountPaise })),
      ]);
      expect(after.every((x) => x.net === 0)).toBe(true);
      // determinism + order independence
      expect(simplifyDebts([...nets].reverse())).toEqual(transfers);
    }
  });
});
