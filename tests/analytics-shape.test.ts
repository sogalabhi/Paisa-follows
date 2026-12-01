import { describe, expect, it } from "vitest";
import { categoryRows, dailySeries, groupAnalyticsSchema, myAnalyticsSchema, wholePercents } from "@/lib/analytics/shape";
import { rng } from "./helpers";

describe("wholePercents", () => {
  it("matches the SRS example", () => {
    // Food 5000, Stay 4000, Transport 2000, Activities 1500 => 12500 total
    expect(wholePercents([500000, 400000, 200000, 150000])).toEqual([40, 32, 16, 12]);
  });
  it("always sums to exactly 100 (property)", () => {
    const r = rng(7);
    for (let i = 0; i < 500; i++) {
      const n = r.int(1, 6);
      const totals = Array.from({ length: n }, () => r.int(1, 1_000_000_000));
      const p = wholePercents(totals);
      expect(p.reduce((a, b) => a + b, 0)).toBe(100);
      p.forEach((x, j) => expect(Math.abs(x - (totals[j] * 100) / totals.reduce((a, b) => a + b, 0))).toBeLessThan(1));
    }
  });
  it("thirds: 34/33/33, earlier row gets the extra point", () => {
    expect(wholePercents([100, 100, 100])).toEqual([34, 33, 33]);
  });
  it("zero total gives zeros; single row is 100", () => {
    expect(wholePercents([0, 0])).toEqual([0, 0]);
    expect(wholePercents([])).toEqual([]);
    expect(wholePercents([5])).toEqual([100]);
  });
  it("is exact for totals beyond 2^53 / 100", () => {
    const big = 90_000_000_000_000; // 9e13 paise
    expect(wholePercents([big, big, big, big])).toEqual([25, 25, 25, 25]);
  });
});

describe("categoryRows", () => {
  it("sorts by amount, drops zero rows, labels", () => {
    const rows = categoryRows([
      { category: "transport", total_paise: 200, count: 1 }, { category: "food", total_paise: 500, count: 2 },
      { category: "stay", total_paise: 0, count: 1 },
    ]);
    expect(rows.map((r) => [r.category, r.percent, r.percentLabel])).toEqual([["food", 71, "71%"], ["transport", 29, "29%"]]);
  });
  it("shows <1% for tiny non-zero categories and still sums to 100 among the rest", () => {
    const rows = categoryRows([{ category: "food", total_paise: 1_000_000, count: 1 }, { category: "others", total_paise: 1, count: 1 }]);
    expect(rows[1].percentLabel).toBe("<1%");
    expect(rows[0].percent + rows[1].percent).toBe(100);
  });
  it("folds unknown categories into others", () => {
    expect(categoryRows([{ category: "weird", total_paise: 5, count: 1 }, { category: "others", total_paise: 5, count: 1 }])[0])
      .toMatchObject({ category: "others", totalPaise: 10, count: 2 });
  });
});

describe("dailySeries", () => {
  it("fills missing days and accumulates", () => {
    const s = dailySeries([{ date: "2026-11-27", total_paise: 100 }, { date: "2026-11-30", total_paise: 50 }]);
    expect(s.map((d) => d.date)).toEqual(["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"]);
    expect(s.map((d) => d.totalPaise)).toEqual([100, 0, 0, 50]);
    expect(s.map((d) => d.cumulativePaise)).toEqual([100, 100, 100, 150]);
  });
  it("crosses month/year/leap boundaries", () => {
    const s = dailySeries([{ date: "2027-12-30", total_paise: 1 }, { date: "2028-01-02", total_paise: 1 }]);
    expect(s.map((d) => d.date)).toEqual(["2027-12-30", "2027-12-31", "2028-01-01", "2028-01-02"]);
    expect(dailySeries([{ date: "2028-02-28", total_paise: 1 }, { date: "2028-03-01", total_paise: 1 }]).map((d) => d.date))
      .toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
  });
  it("does not fill very long spans", () => {
    const s = dailySeries([{ date: "2026-01-01", total_paise: 1 }, { date: "2026-12-01", total_paise: 2 }]);
    expect(s).toHaveLength(2);
    expect(s[1].cumulativePaise).toBe(3);
  });
  it("empty and unsorted input", () => {
    expect(dailySeries([])).toEqual([]);
    expect(dailySeries([{ date: "2026-11-02", total_paise: 2 }, { date: "2026-11-01", total_paise: 1 }]).map((d) => d.cumulativePaise)).toEqual([1, 3]);
  });
});

describe("rpc output schemas", () => {
  it("accept well-formed output and reject floats", () => {
    const ok = { total_paise: 10, expense_count: 1, categories: [], daily: [], members: [], recent: [] };
    expect(groupAnalyticsSchema.safeParse(ok).success).toBe(true);
    expect(groupAnalyticsSchema.safeParse({ ...ok, total_paise: 10.5 }).success).toBe(false);
    const my = { total_paise: 1, shared_paise: 1, personal_paise: 0, expense_count: 1, categories: [], daily: [], groups: [], recent: [] };
    expect(myAnalyticsSchema.safeParse(my).success).toBe(true);
    expect(myAnalyticsSchema.safeParse({ ...my, total_paise: "1" }).success).toBe(false);
  });
});
