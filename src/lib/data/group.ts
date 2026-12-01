import "server-only";
import { logServerError } from "@/lib/errors";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StoredSplitMethod } from "@/lib/validation/schemas";

export interface GroupRow {
  id: string; name: string; description: string | null; avatar_url: string | null;
  group_type: "trip" | "home" | "friends" | "event" | "other"; currency: string; status: "active" | "archived";
  start_date: string | null; end_date: string | null; photos_album_url: string | null; created_by: string; created_at: string;
}
export interface MemberRow {
  userId: string; fullName: string; username: string; avatarUrl: string | null;
  role: "admin" | "member"; status: "active" | "removed";
  paid: number; owed: number; sent: number; received: number; net: number;
  upiId: string | null; phone: string | null;
}
export interface ExpenseRow {
  id: string; description: string; amount_paise: number; paid_by: string; category: string; expense_date: string;
  notes: string | null; split_method: StoredSplitMethod; is_personal: boolean; created_by: string; created_at: string;
  updated_at: string; updated_by: string | null;
  splits: { user_id: string; amount_paise: number; input_value: number | null }[];
}
export interface SettlementRow {
  id: string; paid_by: string; paid_to: string; amount_paise: number; settled_on: string; notes: string | null; created_by: string; created_at: string;
}
export interface GroupBundle {
  group: GroupRow;
  members: MemberRow[]; // active first, then removed
  expenses: ExpenseRow[]; // newest first, capped at RECENT_CAP (the full list lives on the history page)
  expenseCount: number; // shared (non-personal) expenses only: this is the group's own count
  tripSpend: { sharedPaise: number; personalPaise: number }; // the viewer's own spend in this group
  totalSpentPaise: number;
  settlements: SettlementRow[];
  viewerIsAdmin: boolean;
  names: Map<string, string>;
}

export const LIST_CAP = 100;
export const RECENT_CAP = 15;

interface BalanceRpcRow {
  user_id: string; role: "admin" | "member"; status: "active" | "removed";
  paid_paise: number; owed_paise: number; sent_paise: number; received_paise: number; net_paise: number;
}
interface MemberJoin {
  user_id: string;
  profiles: { full_name: string | null; username: string | null; avatar_url: string | null } | { full_name: string | null; username: string | null; avatar_url: string | null }[] | null;
}

/** Everything the group screens need, in a few parallel queries. Returns null if not found / no access. */
export async function loadGroup(supabase: SupabaseClient, groupId: string, viewerId: string): Promise<GroupBundle | null> {
  // Everything that only needs the group id runs in one round trip. A non-member gets an error from the
  // balances RPC, so the group row is checked first and the rest is ignored if it is missing.
  const [grp, bal, mem, exp, expCount, set, trip] = await Promise.all([
    supabase.from("groups").select("*").eq("id", groupId).maybeSingle<GroupRow>(),
    supabase.rpc("group_balances", { p_group_id: groupId }),
    supabase.from("group_members").select("user_id, profiles!group_members_user_id_fkey(full_name, username, avatar_url)").eq("group_id", groupId),
    supabase.from("expenses").select("*").eq("group_id", groupId).is("deleted_at", null)
      .order("expense_date", { ascending: false }).order("created_at", { ascending: false }).limit(RECENT_CAP),
    supabase.from("expenses").select("id", { count: "exact", head: true }).eq("group_id", groupId).is("deleted_at", null).eq("is_personal", false),
    supabase.from("settlements").select("*").eq("group_id", groupId).order("created_at", { ascending: false }).limit(LIST_CAP),
    supabase.rpc("my_trip_spend", { p_group_id: groupId }),
  ]);
  const group = grp.data;
  if (!group) return null;
  if (bal.error || mem.error || exp.error || set.error || trip.error) {
    logServerError("group.load", bal.error ?? mem.error ?? exp.error ?? set.error ?? trip.error);
    throw new Error("group load failed");
  }

  const expenses = (exp.data ?? []) as Omit<ExpenseRow, "splits">[];
  const ids = expenses.map((e) => e.id);
  const memberIds = ((bal.data ?? []) as BalanceRpcRow[]).map((b) => b.user_id);
  // Second (and last) round trip: splits and payment details only need ids from the first.
  const [{ data: splitRows, error: splitErr }, { data: pay }] = await Promise.all([
    ids.length
      ? supabase.from("expense_splits").select("expense_id, user_id, amount_paise, input_value").in("expense_id", ids)
      : Promise.resolve({ data: [], error: null }),
    memberIds.length
      ? supabase.from("profile_payment_details").select("user_id, upi_id, phone").in("user_id", memberIds)
      : Promise.resolve({ data: [] }),
  ]);
  if (splitErr) { logServerError("group.splits", splitErr); throw new Error("group load failed"); }
  const byExpense = new Map<string, ExpenseRow["splits"]>();
  for (const s of (splitRows ?? []) as (ExpenseRow["splits"][number] & { expense_id: string })[]) {
    const list = byExpense.get(s.expense_id) ?? [];
    list.push({ user_id: s.user_id, amount_paise: s.amount_paise, input_value: s.input_value });
    byExpense.set(s.expense_id, list);
  }

  const payBy = new Map((pay ?? []).map((p: { user_id: string; upi_id: string | null; phone: string | null }) => [p.user_id, p]));
  const profBy = new Map<string, { full_name: string | null; username: string | null; avatar_url: string | null }>();
  for (const m of (mem.data ?? []) as unknown as MemberJoin[]) {
    const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
    if (p) profBy.set(m.user_id, p);
  }

  const members: MemberRow[] = ((bal.data ?? []) as BalanceRpcRow[]).map((b) => {
    const p = profBy.get(b.user_id);
    const pd = payBy.get(b.user_id);
    return {
      userId: b.user_id, fullName: p?.full_name ?? "Unknown", username: p?.username ?? "", avatarUrl: p?.avatar_url ?? null,
      role: b.role, status: b.status, paid: b.paid_paise, owed: b.owed_paise, sent: b.sent_paise, received: b.received_paise, net: b.net_paise,
      upiId: pd?.upi_id ?? null, phone: pd?.phone ?? null,
    };
  });
  members.sort((a, b) => (a.status === b.status ? a.fullName.localeCompare(b.fullName) : a.status === "active" ? -1 : 1));

  return {
    group,
    members,
    expenses: expenses.map((e) => ({ ...e, splits: byExpense.get(e.id) ?? [] })),
    expenseCount: expCount.count ?? 0,
    tripSpend: tripSpendOf(trip.data),
    totalSpentPaise: members.reduce((a, m) => a + m.paid, 0),
    settlements: (set.data ?? []) as SettlementRow[],
    viewerIsAdmin: members.some((m) => m.userId === viewerId && m.status === "active" && m.role === "admin"),
    names: new Map(members.map((m) => [m.userId, m.fullName])),
  };
}

function tripSpendOf(data: unknown): GroupBundle["tripSpend"] {
  const row = (Array.isArray(data) ? data[0] : data) as { shared_paise?: number; personal_paise?: number } | null | undefined;
  return { sharedPaise: row?.shared_paise ?? 0, personalPaise: row?.personal_paise ?? 0 };
}

/** One expense with its splits (RLS decides visibility: someone else's personal expense comes back as null). */
export async function loadExpense(supabase: SupabaseClient, groupId: string, expenseId: string): Promise<ExpenseRow | null> {
  const [{ data: e }, { data: splits, error }] = await Promise.all([
    supabase.from("expenses").select("*").eq("id", expenseId).eq("group_id", groupId).is("deleted_at", null).maybeSingle(),
    supabase.from("expense_splits").select("user_id, amount_paise, input_value").eq("expense_id", expenseId),
  ]);
  if (!e) return null;
  if (error) { logServerError("expense.load", error); throw new Error("expense load failed"); }
  return { ...(e as Omit<ExpenseRow, "splits">), splits: (splits ?? []) as ExpenseRow["splits"] };
}

export interface GroupSummary {
  group_id: string; name: string; group_type: GroupRow["group_type"]; status: GroupRow["status"];
  role: "admin" | "member"; member_count: number; my_net_paise: number;
}
