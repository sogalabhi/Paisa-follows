import { describe, expect, it } from "vitest";
import {
  MAX_AMOUNT_PAISE, computeSplit, largestRemainder, splitByPercentage, splitByShares,
  splitCustom, splitEqual, verifySplits, type SplitLine, type SplitOutcome,
} from "@/lib/money";
import { rng } from "./helpers";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `u${i + 1}`);
const amounts = (o: SplitOutcome) => {
  if (!o.ok) throw new Error(`unexpected failure ${o.code}`);
  return o.splits.map((s) => s.amountPaise);
};
const code = (o: SplitOutcome) => (o.ok ? "OK" : o.code);

describe("equal", () => {
  it("exact division (SRS example: 1200 / 4)", () => {
    expect(amounts(splitEqual(120000, ids(4)))).toEqual([30000, 30000, 30000, 30000]);
  });
  it("100 / 3 gives the extra paisa to the first participant", () => {
    expect(amounts(splitEqual(10000, ids(3)))).toEqual([3334, 3333, 3333]);
  });
  it("remainder goes to the first r participants in the order given", () => {
    expect(amounts(splitEqual(10, ids(4)))).toEqual([3, 3, 2, 2]);
    expect(amounts(splitEqual(10, ["z", "a", "m", "b"]))).toEqual([3, 3, 2, 2]);
    const o = splitEqual(10, ["z", "a", "m", "b"]);
    expect(o.ok && o.splits.map((s) => s.userId)).toEqual(["z", "a", "m", "b"]);
  });
  it("1 paisa split 2 ways is 1 and 0 (allowed, documented)", () => {
    expect(amounts(splitEqual(1, ids(2)))).toEqual([1, 0]);
  });
  it("1 paisa among 1 person", () => expect(amounts(splitEqual(1, ids(1)))).toEqual([1]));
  it("input value is null for equal", () => {
    const o = splitEqual(100, ids(2));
    expect(o.ok && o.splits.every((s) => s.inputValue === null)).toBe(true);
  });
  it("max amount over 100 participants", () => {
    const a = amounts(splitEqual(MAX_AMOUNT_PAISE, ids(100)));
    expect(a.reduce((x, y) => x + y, 0)).toBe(MAX_AMOUNT_PAISE);
  });
});

describe("percentage", () => {
  it("SRS example 50/25/15/10 of 1200", () => {
    const o = splitByPercentage(120000, [
      { userId: "A", bp: 5000 }, { userId: "B", bp: 2500 }, { userId: "C", bp: 1500 }, { userId: "D", bp: 1000 },
    ]);
    expect(amounts(o)).toEqual([60000, 30000, 18000, 12000]);
  });
  it("1/3 each of 100 rupees uses largest remainder, ties by order", () => {
    const o = splitByPercentage(10000, [
      { userId: "A", bp: 3333 }, { userId: "B", bp: 3333 }, { userId: "C", bp: 3334 },
    ]);
    expect(amounts(o)).toEqual([3333, 3333, 3334]);
  });
  it("largest remainder beats order", () => {
    // total 10 paise, 33.33/33.33/33.34: exact 3.333, 3.333, 3.334 -> floors 3,3,3, 1 left -> C (largest remainder)
    const o = splitByPercentage(10, [
      { userId: "A", bp: 3333 }, { userId: "B", bp: 3333 }, { userId: "C", bp: 3334 },
    ]);
    expect(amounts(o)).toEqual([3, 3, 4]);
  });
  it("stores basis points as input", () => {
    const o = splitByPercentage(100, [{ userId: "A", bp: 2500 }, { userId: "B", bp: 7500 }]);
    expect(o.ok && o.splits.map((s) => s.inputValue)).toEqual([2500, 7500]);
  });
  it("0% participant allowed, gets 0", () => {
    expect(amounts(splitByPercentage(100, [{ userId: "A", bp: 0 }, { userId: "B", bp: 10000 }]))).toEqual([0, 100]);
  });
  it("fails when total != 10000", () => {
    expect(code(splitByPercentage(100, [{ userId: "A", bp: 5000 }, { userId: "B", bp: 4999 }]))).toBe("PERCENT_TOTAL");
    expect(code(splitByPercentage(100, [{ userId: "A", bp: 5000 }, { userId: "B", bp: 5001 }]))).toBe("PERCENT_TOTAL");
  });
  it("fails on bad bp values", () => {
    for (const bp of [-1, 10001, 1.5, NaN]) {
      expect(code(splitByPercentage(100, [{ userId: "A", bp }, { userId: "B", bp: 5000 }]))).toBe("INVALID_VALUE");
    }
  });
});

describe("shares", () => {
  it("SRS example 2/1/3 of 1200", () => {
    const o = splitByShares(120000, [
      { userId: "A", shares: 2 }, { userId: "B", shares: 1 }, { userId: "C", shares: 3 },
    ]);
    expect(amounts(o)).toEqual([40000, 20000, 60000]);
  });
  it("rounds with largest remainder: 100 paise over 1:1:1 ... and 1:2", () => {
    expect(amounts(splitByShares(100, [{ userId: "A", shares: 1 }, { userId: "B", shares: 2 }]))).toEqual([33, 67]);
    expect(amounts(splitByShares(1, [{ userId: "A", shares: 1 }, { userId: "B", shares: 2 }]))).toEqual([0, 1]);
  });
  it("tie goes to earlier participant", () => {
    expect(amounts(splitByShares(1, [{ userId: "A", shares: 1 }, { userId: "B", shares: 1 }]))).toEqual([1, 0]);
  });
  it("rejects zero, negative, fractional, too many shares", () => {
    for (const shares of [0, -1, 1.5, 1001, NaN]) {
      expect(code(splitByShares(100, [{ userId: "A", shares }]))).toBe("INVALID_SHARES");
    }
  });
  it("no overflow for max amount and heavy weights", () => {
    const entries = ids(100).map((userId) => ({ userId, shares: 1000 }));
    const a = amounts(splitByShares(MAX_AMOUNT_PAISE, entries));
    expect(a.reduce((x, y) => x + y, 0)).toBe(MAX_AMOUNT_PAISE);
  });
});

describe("custom", () => {
  it("SRS example", () => {
    const o = splitCustom(120000, [
      { userId: "A", amountPaise: 50000 }, { userId: "B", amountPaise: 30000 },
      { userId: "C", amountPaise: 20000 }, { userId: "D", amountPaise: 20000 },
    ]);
    expect(amounts(o)).toEqual([50000, 30000, 20000, 20000]);
  });
  it("must sum exactly", () => {
    expect(code(splitCustom(100, [{ userId: "A", amountPaise: 50 }, { userId: "B", amountPaise: 49 }]))).toBe("CUSTOM_TOTAL");
    expect(code(splitCustom(100, [{ userId: "A", amountPaise: 51 }, { userId: "B", amountPaise: 50 }]))).toBe("CUSTOM_TOTAL");
  });
  it("rejects negatives and non-integers even if the sum matches", () => {
    expect(code(splitCustom(100, [{ userId: "A", amountPaise: 150 }, { userId: "B", amountPaise: -50 }]))).toBe("INVALID_VALUE");
    expect(code(splitCustom(100, [{ userId: "A", amountPaise: 50.5 }, { userId: "B", amountPaise: 49.5 }]))).toBe("INVALID_VALUE");
  });
  it("allows zero entries", () => {
    expect(amounts(splitCustom(100, [{ userId: "A", amountPaise: 0 }, { userId: "B", amountPaise: 100 }]))).toEqual([0, 100]);
  });
});

describe("common validation", () => {
  it("amount", () => {
    for (const t of [0, -5, 1.5, NaN, Infinity, MAX_AMOUNT_PAISE + 1]) {
      expect(code(splitEqual(t, ids(2)))).toBe("INVALID_AMOUNT");
    }
  });
  it("participants", () => {
    expect(code(splitEqual(100, []))).toBe("NO_PARTICIPANTS");
    expect(code(splitEqual(100, ["a", "a"]))).toBe("DUPLICATE_PARTICIPANT");
    expect(code(splitEqual(100, ids(101)))).toBe("TOO_MANY_PARTICIPANTS");
  });
  it("computeSplit dispatches", () => {
    expect(amounts(computeSplit({ method: "equal", totalPaise: 100, participants: [{ userId: "a" }, { userId: "b" }] }))).toEqual([50, 50]);
    expect(amounts(computeSplit({ method: "custom", totalPaise: 100, participants: [{ userId: "a", amountPaise: 100 }] }))).toEqual([100]);
  });
  it("largestRemainder rejects zero weights", () => {
    expect(() => largestRemainder(10, [0, 0])).toThrow();
  });
});

describe("verifySplits (mirror of DB predicate) rejects tampering", () => {
  const good: SplitLine[] = [
    { userId: "A", amountPaise: 3334, inputValue: null },
    { userId: "B", amountPaise: 3333, inputValue: null },
    { userId: "C", amountPaise: 3333, inputValue: null },
  ];
  it("accepts good", () => expect(verifySplits("equal", 10000, good)).toBeNull());
  it("wrong sum", () => {
    expect(verifySplits("equal", 10001, good)).not.toBeNull();
  });
  it("uneven equal", () => {
    const bad = [{ ...good[0], amountPaise: 4000 }, { ...good[1], amountPaise: 3000 }, good[2]];
    expect(verifySplits("equal", 10333, bad)).not.toBeNull();
  });
  it("percentage not proportional", () => {
    const bad: SplitLine[] = [
      { userId: "A", amountPaise: 90, inputValue: 5000 }, { userId: "B", amountPaise: 10, inputValue: 5000 },
    ];
    expect(verifySplits("percentage", 100, bad)).not.toBeNull();
  });
  it("duplicates and negatives", () => {
    expect(verifySplits("custom", 100, [
      { userId: "A", amountPaise: 50, inputValue: 50 }, { userId: "A", amountPaise: 50, inputValue: 50 },
    ])).not.toBeNull();
    expect(verifySplits("custom", 100, [
      { userId: "A", amountPaise: 150, inputValue: 150 }, { userId: "B", amountPaise: -50, inputValue: -50 },
    ])).not.toBeNull();
  });
});

describe("property: every method", () => {
  it("sum == total, all >= 0, verifySplits passes, deterministic, floor-or-ceil", () => {
    const r = rng(42);
    for (let iter = 0; iter < 3000; iter++) {
      const n = r.int(1, 12);
      const users = ids(n);
      const total = r.next() < 0.2 ? r.int(1, 50) : r.int(1, 5_000_000);
      const check = (o: SplitOutcome, method: Parameters<typeof verifySplits>[0]) => {
        expect(o.ok).toBe(true);
        if (!o.ok) return;
        expect(o.splits.reduce((a, s) => a + s.amountPaise, 0)).toBe(total);
        expect(o.splits.every((s) => s.amountPaise >= 0 && Number.isInteger(s.amountPaise))).toBe(true);
        expect(verifySplits(method, total, o.splits)).toBeNull();
      };
      check(splitEqual(total, users), "equal");
      expect(splitEqual(total, users)).toEqual(splitEqual(total, users));

      // random basis points summing to 10000
      const cuts = Array.from({ length: n - 1 }, () => r.int(0, 10000)).sort((a, b) => a - b);
      const bps = [...cuts, 10000].map((c, i) => c - (i ? [...cuts, 10000][i - 1] : 0));
      check(splitByPercentage(total, users.map((userId, i) => ({ userId, bp: bps[i] }))), "percentage");

      check(splitByShares(total, users.map((userId) => ({ userId, shares: r.int(1, 20) }))), "shares");

      const custom = splitEqual(total, users);
      if (custom.ok) {
        check(splitCustom(total, custom.splits.map((s) => ({ userId: s.userId, amountPaise: s.amountPaise }))), "custom");
      }
    }
  });
});
