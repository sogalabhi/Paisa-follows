import "server-only";
import { logServerError } from "@/lib/errors";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExpenseRow } from "./group";
import { searchRpcArgs, PAGE_SIZE, type HistoryFilters } from "@/lib/history/filters";
import type { AnalyticsFilters } from "@/lib/analytics/filters";
import {
  groupAnalyticsSchema, myAnalyticsSchema, type GroupAnalytics, type MyAnalytics,
} from "@/lib/analytics/shape";

export interface SearchResult { total: number; sharedPaise: number; rows: ExpenseRow[] }

interface SearchRpc { total: number; shared_paise: number; rows: ExpenseRow[] }

/** One page of the filtered history (all filtering, sorting and paging happen in Postgres). */
export async function searchExpenses(
  supabase: SupabaseClient, groupId: string, filters: HistoryFilters, paging?: { limit: number; offset: number },
): Promise<SearchResult> {
  const limit = paging?.limit ?? PAGE_SIZE;
  const offset = paging?.offset ?? (filters.page - 1) * PAGE_SIZE;
  const { data, error } = await supabase.rpc("search_expenses", { p_group_id: groupId, ...searchRpcArgs(filters), p_limit: limit, p_offset: offset });
  if (error || !data) { logServerError("history.search_expenses", error ?? { code: "SHAPE", message: "no data" }); throw new Error("history load failed"); }
  const r = data as SearchRpc;
  return { total: r.total, sharedPaise: r.shared_paise, rows: r.rows };
}

export const EXPORT_PAGE = 1000;
export const EXPORT_MAX_ROWS = 20_000;

/** Every row matching the filters (paged internally), capped at EXPORT_MAX_ROWS. */
export async function searchAllExpenses(supabase: SupabaseClient, groupId: string, filters: HistoryFilters) {
  const rows: ExpenseRow[] = [];
  let total = 0;
  for (let offset = 0; offset < EXPORT_MAX_ROWS; offset += EXPORT_PAGE) {
    const page = await searchExpenses(supabase, groupId, filters, { limit: EXPORT_PAGE, offset });
    total = page.total;
    rows.push(...page.rows);
    if (page.rows.length < EXPORT_PAGE || rows.length >= total) break;
  }
  return { rows, total, truncated: rows.length < total };
}

export async function loadGroupAnalytics(supabase: SupabaseClient, groupId: string, f: AnalyticsFilters): Promise<GroupAnalytics> {
  const { data, error } = await supabase.rpc("group_analytics", {
    p_group_id: groupId, p_from: f.from ?? null, p_to: f.to ?? null, p_category: f.category ?? null, p_member: f.member ?? null,
  });
  const parsed = groupAnalyticsSchema.safeParse(data);
  if (error || !parsed.success) { logServerError("analytics.group_analytics", error ?? { code: "SHAPE", message: (parsed.error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.code}`).join("; ") }); throw new Error("analytics load failed"); }
  return parsed.data;
}

export async function loadMyAnalytics(supabase: SupabaseClient, f: AnalyticsFilters): Promise<MyAnalytics> {
  const { data, error } = await supabase.rpc("my_analytics", {
    p_group_id: f.group ?? null, p_from: f.from ?? null, p_to: f.to ?? null, p_category: f.category ?? null, p_member: f.member ?? null,
  });
  const parsed = myAnalyticsSchema.safeParse(data);
  if (error || !parsed.success) { logServerError("analytics.my_analytics", error ?? { code: "SHAPE", message: (parsed.error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.code}`).join("; ") }); throw new Error("analytics load failed"); }
  return parsed.data;
}

export interface PersonOption { userId: string; name: string }

/** People I share an active group with (for the member filter on the overall analytics screen). */
export async function loadCoMembers(supabase: SupabaseClient, groupId: string | null, viewerId: string): Promise<PersonOption[]> {
  // With no group, row-level security already limits group_members to groups I am an active member of.
  let q = supabase.from("group_members").select("user_id, profiles!group_members_user_id_fkey(full_name)").eq("status", "active");
  if (groupId) q = q.eq("group_id", groupId);
  const { data } = await q;
  const seen = new Map<string, string>();
  for (const m of (data ?? []) as unknown as { user_id: string; profiles: { full_name: string | null } | { full_name: string | null }[] | null }[]) {
    if (m.user_id === viewerId) continue;
    const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
    seen.set(m.user_id, p?.full_name ?? "Unknown");
  }
  return [...seen.entries()].map(([userId, name]) => ({ userId, name })).sort((a, b) => a.name.localeCompare(b.name));
}
