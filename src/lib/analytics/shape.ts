/**
 * Pure helpers over the analytics RPC output. All money stays integer paise; percentages are
 * display-only, computed last, and never fed back into any total.
 */
import { z } from "zod";
import { EXPENSE_CATEGORIES } from "@/lib/validation/schemas";

const paise = z.number().int().safe();
const cat = z.object({ category: z.string(), total_paise: paise, count: z.number().int() });
const day = z.object({ date: z.string(), total_paise: paise, count: z.number().int().optional() });

export const groupAnalyticsSchema = z.object({
  total_paise: paise, expense_count: z.number().int(),
  categories: z.array(cat), daily: z.array(day),
  members: z.array(z.object({ user_id: z.string(), paid_paise: paise, consumed_paise: paise, net_paise: paise })),
  recent: z.array(z.object({ id: z.string(), description: z.string(), amount_paise: paise, paid_by: z.string(), category: z.string(), expense_date: z.string() })),
});
export type GroupAnalytics = z.infer<typeof groupAnalyticsSchema>;

export const myAnalyticsSchema = z.object({
  total_paise: paise, shared_paise: paise, personal_paise: paise, expense_count: z.number().int(),
  categories: z.array(cat), daily: z.array(day),
  groups: z.array(z.object({ group_id: z.string(), name: z.string(), paid_paise: paise, consumed_paise: paise, net_paise: paise, personal_paise: paise })),
  recent: z.array(z.object({
    id: z.string(), group_id: z.string(), group_name: z.string(), description: z.string(), amount_paise: paise,
    mine_paise: paise, category: z.string(), expense_date: z.string(), is_personal: z.boolean(),
  })),
});
export type MyAnalytics = z.infer<typeof myAnalyticsSchema>;

/** Unknown categories (should not happen: the DB restricts them) fold into "others". */
export function normaliseCategory(c: string): (typeof EXPENSE_CATEGORIES)[number] {
  return (EXPENSE_CATEGORIES as readonly string[]).includes(c) ? (c as (typeof EXPENSE_CATEGORIES)[number]) : "others";
}

/**
 * Whole-number percentages that always add up to exactly 100 (largest remainder, BigInt arithmetic so
 * very large paise totals cannot lose precision). Ties go to the earlier row. All zeros if the total is 0.
 */
export function wholePercents(totals: number[]): number[] {
  const sum = totals.reduce((a, b) => a + BigInt(b), 0n);
  if (sum <= 0n) return totals.map(() => 0);
  const base = totals.map((t) => (BigInt(t) * 100n) / sum);
  const rem = totals.map((t) => (BigInt(t) * 100n) % sum);
  let left = 100 - base.reduce((a, b) => a + Number(b), 0);
  const order = totals.map((_, i) => i).sort((a, b) => (rem[a] === rem[b] ? a - b : rem[a] > rem[b] ? -1 : 1));
  const out = base.map(Number);
  for (const i of order) {
    if (left <= 0) break;
    out[i] += 1; left -= 1;
  }
  return out;
}

export interface CategoryRow { category: (typeof EXPENSE_CATEGORIES)[number]; totalPaise: number; count: number; percent: number; percentLabel: string }

/**
 * Category rows sorted by amount (desc), with display percentages. A category that is non-zero but
 * rounds to 0% is shown as "<1%" rather than "0%". The label is for display only.
 */
export function categoryRows(rows: { category: string; total_paise: number; count: number }[]): CategoryRow[] {
  const merged = new Map<CategoryRow["category"], { totalPaise: number; count: number }>();
  for (const r of rows) {
    const c = normaliseCategory(r.category);
    const cur = merged.get(c) ?? { totalPaise: 0, count: 0 };
    merged.set(c, { totalPaise: cur.totalPaise + r.total_paise, count: cur.count + r.count });
  }
  const list = [...merged.entries()]
    .map(([category, v]) => ({ category, ...v }))
    .filter((r) => r.totalPaise > 0)
    .sort((a, b) => b.totalPaise - a.totalPaise || a.category.localeCompare(b.category));
  const pct = wholePercents(list.map((r) => r.totalPaise));
  return list.map((r, i) => ({
    ...r, percent: pct[i], percentLabel: pct[i] === 0 ? "<1%" : `${pct[i]}%`,
  }));
}

export interface DayPoint { date: string; totalPaise: number; cumulativePaise: number }

const addDay = (iso: string): string => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};
const diffDays = (a: string, b: string): number => {
  const t = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86_400_000);
};

/**
 * Daily series with a running total. If the span is at most `maxFill` days, days without spending are
 * filled with 0 so the chart's time axis is honest; for longer spans only days with data are kept.
 */
export function dailySeries(daily: { date: string; total_paise: number }[], maxFill = 120): DayPoint[] {
  if (daily.length === 0) return [];
  const sorted = [...daily].sort((a, b) => (a.date < b.date ? -1 : 1));
  const byDate = new Map(sorted.map((d) => [d.date, d.total_paise]));
  const first = sorted[0].date, last = sorted[sorted.length - 1].date;
  const dates: string[] = [];
  if (diffDays(first, last) <= maxFill) {
    for (let d = first; d <= last; d = addDay(d)) dates.push(d);
  } else {
    dates.push(...sorted.map((d) => d.date));
  }
  let run = 0;
  return dates.map((date) => {
    const v = byDate.get(date) ?? 0;
    run += v;
    return { date, totalPaise: v, cumulativePaise: run };
  });
}
