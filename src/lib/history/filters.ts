import {
  categoryParam, dateParam, methodParam, orderedRange, paiseToInput, rupeesParam, textParam, uuidParam,
  first, type RawParams,
} from "./params";
import type { ExpenseCategory } from "@/lib/validation/schemas";
import type { SplitMethod } from "@/lib/money";

export const HISTORY_SORTS = ["newest", "oldest", "highest", "lowest"] as const;
export type HistorySort = (typeof HISTORY_SORTS)[number];
export const SORT_LABELS: Record<HistorySort, string> = {
  newest: "Newest first", oldest: "Oldest first", highest: "Highest amount", lowest: "Lowest amount",
};
export const HISTORY_SCOPES = ["shared", "personal"] as const;
export type HistoryScope = (typeof HISTORY_SCOPES)[number];
export const PAGE_SIZE = 25;
const MAX_PAGE = 2000;

export interface HistoryFilters {
  q?: string;
  from?: string;
  to?: string;
  category?: ExpenseCategory;
  paidBy?: string;
  participant?: string;
  /** inclusive bounds, integer paise */
  min?: number;
  max?: number;
  method?: SplitMethod;
  scope?: HistoryScope;
  sort: HistorySort;
  page: number;
}

export function parseHistoryParams(raw: RawParams): HistoryFilters {
  const [from, to] = orderedRange(dateParam(raw, "from"), dateParam(raw, "to"));
  const [min, max] = orderedRange(rupeesParam(raw, "min"), rupeesParam(raw, "max"));
  const sortRaw = first(raw, "sort")?.trim();
  const scopeRaw = first(raw, "scope")?.trim();
  const pageRaw = first(raw, "page")?.trim();
  const page = pageRaw && /^\d{1,4}$/.test(pageRaw) ? Math.min(Math.max(Number(pageRaw), 1), MAX_PAGE) : 1;
  return {
    q: textParam(raw, "q"),
    from, to,
    category: categoryParam(raw),
    paidBy: uuidParam(raw, "paidBy"),
    participant: uuidParam(raw, "participant"),
    min, max,
    // a split-method filter only makes sense for shared expenses; "personal" scope + method is simply empty
    method: methodParam(raw),
    scope: HISTORY_SCOPES.find((s) => s === scopeRaw),
    sort: HISTORY_SORTS.find((s) => s === sortRaw) ?? "newest",
    page,
  };
}

/** Canonical query string (omits defaults). Used for links, the form's "clear" and the CSV export. */
export function historyQuery(f: Partial<HistoryFilters>, opts: { page?: boolean } = {}): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.category) p.set("category", f.category);
  if (f.paidBy) p.set("paidBy", f.paidBy);
  if (f.participant) p.set("participant", f.participant);
  if (f.min !== undefined) p.set("min", paiseToInput(f.min));
  if (f.max !== undefined) p.set("max", paiseToInput(f.max));
  if (f.method) p.set("method", f.method);
  if (f.scope) p.set("scope", f.scope);
  if (f.sort && f.sort !== "newest") p.set("sort", f.sort);
  if (opts.page && f.page && f.page > 1) p.set("page", String(f.page));
  return p.toString();
}

/** How many filters (not sort/page) are active. */
export function activeFilterCount(f: HistoryFilters): number {
  return [f.q, f.from, f.to, f.category, f.paidBy, f.participant, f.min, f.max, f.method, f.scope].filter((v) => v !== undefined).length;
}

/** Arguments for the search_expenses RPC (without group id). Paging is added by the caller. */
export function searchRpcArgs(f: HistoryFilters) {
  return {
    p_scope: f.scope ?? "all", p_q: f.q ?? null, p_from: f.from ?? null, p_to: f.to ?? null,
    p_category: f.category ?? null, p_paid_by: f.paidBy ?? null, p_participant: f.participant ?? null,
    p_min: f.min ?? null, p_max: f.max ?? null, p_method: f.method ?? null, p_sort: f.sort,
  };
}
