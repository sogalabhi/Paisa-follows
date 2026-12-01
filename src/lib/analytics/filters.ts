import { categoryParam, dateParam, orderedRange, uuidParam, type RawParams } from "@/lib/history/params";
import type { ExpenseCategory } from "@/lib/validation/schemas";

export interface AnalyticsFilters {
  from?: string; to?: string; category?: ExpenseCategory; member?: string; group?: string;
}

export function parseAnalyticsParams(raw: RawParams, opts: { allowGroup: boolean }): AnalyticsFilters {
  const [from, to] = orderedRange(dateParam(raw, "from"), dateParam(raw, "to"));
  return {
    from, to, category: categoryParam(raw), member: uuidParam(raw, "member"),
    group: opts.allowGroup ? uuidParam(raw, "group") : undefined,
  };
}

export function analyticsQuery(f: AnalyticsFilters): string {
  const p = new URLSearchParams();
  if (f.group) p.set("group", f.group);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.category) p.set("category", f.category);
  if (f.member) p.set("member", f.member);
  return p.toString();
}

export function analyticsActiveCount(f: AnalyticsFilters): number {
  return [f.from, f.to, f.category, f.member, f.group].filter((v) => v !== undefined).length;
}
