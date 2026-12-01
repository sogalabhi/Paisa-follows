import { describe, expect, it } from "vitest";
import { activeFilterCount, historyQuery, parseHistoryParams, searchRpcArgs } from "@/lib/history/filters";
import { parseAnalyticsParams, analyticsQuery } from "@/lib/analytics/filters";
import { isRealDate } from "@/lib/history/params";

const U = "11111111-1111-4111-8111-111111111111";

describe("parseHistoryParams", () => {
  it("defaults", () => {
    expect(parseHistoryParams({})).toEqual({ sort: "newest", page: 1 });
  });
  it("parses every filter", () => {
    const f = parseHistoryParams({
      q: " dinner ", from: "2026-11-01", to: "2026-11-30", category: "food", paidBy: U, participant: U,
      min: "100", max: "1,200.50", method: "custom", scope: "shared", sort: "highest", page: "3",
    });
    expect(f).toEqual({
      q: "dinner", from: "2026-11-01", to: "2026-11-30", category: "food", paidBy: U, participant: U,
      min: 10000, max: 120050, method: "custom", scope: "shared", sort: "highest", page: 3,
    });
  });
  it("ignores bad values individually and never throws", () => {
    const f = parseHistoryParams({
      from: "2026-02-31", to: "yesterday", category: "rent", paidBy: "not-a-uuid", participant: "1; drop table",
      min: "-5", max: "abc", method: "personal", scope: "everything", sort: "random", page: "-1", q: "x".repeat(101),
    });
    expect(f).toEqual({ sort: "newest", page: 1 });
  });
  it("handles repeated and odd params", () => {
    expect(parseHistoryParams({ category: ["food", "stay"] }).category).toBe("food");
    expect(parseHistoryParams({ q: "a\u0000b" }).q).toBeUndefined();
    expect(parseHistoryParams({ page: "99999999" }).page).toBe(1);
    expect(parseHistoryParams({ page: "5000" }).page).toBe(2000);
    expect(parseHistoryParams({ min: "1e3" }).min).toBeUndefined();
    expect(parseHistoryParams({ min: "0" }).min).toBe(0);
  });
  it("swaps reversed ranges", () => {
    const f = parseHistoryParams({ from: "2026-12-01", to: "2026-11-01", min: "500", max: "100" });
    expect(f).toMatchObject({ from: "2026-11-01", to: "2026-12-01", min: 10000, max: 50000 });
  });
  it("keeps LIKE wildcards as typed (they are escaped in SQL)", () => {
    expect(parseHistoryParams({ q: "100%_" }).q).toBe("100%_");
  });
  it("isRealDate", () => {
    expect(isRealDate("2024-02-29")).toBe(true);
    expect(isRealDate("2026-02-29")).toBe(false);
    expect(isRealDate("2026-13-01")).toBe(false);
    expect(isRealDate("0099-01-01")).toBe(false);
  });
});

describe("historyQuery", () => {
  it("round-trips and omits defaults", () => {
    const f = parseHistoryParams({ q: "a b&c", category: "stay", min: "10.5", sort: "oldest", page: "2" });
    const qs = historyQuery(f, { page: true });
    expect(qs).toBe("q=a+b%26c&category=stay&min=10.50&sort=oldest&page=2");
    expect(parseHistoryParams(Object.fromEntries(new URLSearchParams(qs)))).toEqual(f);
    expect(historyQuery({ sort: "newest", page: 1 })).toBe("");
    expect(historyQuery(f)).not.toContain("page");
  });
  it("counts active filters, not sort or page", () => {
    expect(activeFilterCount(parseHistoryParams({ q: "x", sort: "oldest", page: "4", category: "food" }))).toBe(2);
  });
  it("maps to rpc args with nulls for unset values", () => {
    expect(searchRpcArgs(parseHistoryParams({ min: "1" }))).toMatchObject({ p_min: 100, p_max: null, p_scope: "all", p_sort: "newest", p_q: null });
  });
});

describe("parseAnalyticsParams", () => {
  it("parses filters; group only where allowed", () => {
    const raw = { from: "2026-11-01", category: "food", member: U, group: U };
    expect(parseAnalyticsParams(raw, { allowGroup: true })).toEqual({ from: "2026-11-01", category: "food", member: U, group: U, to: undefined });
    expect(parseAnalyticsParams(raw, { allowGroup: false }).group).toBeUndefined();
    expect(analyticsQuery(parseAnalyticsParams(raw, { allowGroup: true }))).toBe(`group=${U}&from=2026-11-01&category=food&member=${U}`);
  });
  it("ignores bad values", () => {
    expect(parseAnalyticsParams({ from: "x", category: "y", member: "z", group: "w" }, { allowGroup: true }))
      .toEqual({ from: undefined, to: undefined, category: undefined, member: undefined, group: undefined });
  });
});
