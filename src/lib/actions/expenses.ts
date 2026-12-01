"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { fail, logServerError, toUserMessage, type ActionResult } from "@/lib/errors";
import { expenseInputSchema, uuidSchema } from "@/lib/validation/schemas";
import { zodFieldErrors } from "@/lib/validation/util";
import { buildExpenseSplits, resolveExpense } from "@/lib/expenses/build";
import { verifySplits } from "@/lib/money";

/**
 * Create or update an expense. The client sends only raw text inputs; the split is recomputed here
 * with the same pure functions, checked once more, then validated again by the database RPC.
 */
export async function saveExpense(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = expenseInputSchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const e = parsed.data;

  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) return fail("Please sign in again.");

  const r = resolveExpense(e, user.id);
  const built = buildExpenseSplits({ amount: e.amount, method: r.method, participants: r.participants });
  if (!built.ok) return fail(built.message, { [built.field]: built.message });
  const problem = verifySplits(r.method, built.amountPaise, built.splits);
  if (problem) {
    logServerError("saveExpense.verify", { message: "PF_SPLIT_METHOD" });
    return fail("The split doesn't look right. Please review it and try again.");
  }

  const splits = built.splits.map((s) => ({ user_id: s.userId, amount_paise: s.amountPaise, input_value: s.inputValue }));
  const common = {
    p_description: e.description, p_amount_paise: built.amountPaise, p_paid_by: r.paidBy, p_category: e.category,
    p_expense_date: e.date, p_notes: e.notes ?? null, p_split_method: r.dbMethod, p_splits: splits,
  };

  let id: string;
  if (e.expenseId) {
    const { error } = await supabase.rpc("update_expense", { p_expense_id: e.expenseId, ...common });
    if (error) {
      logServerError("updateExpense", error);
      return fail(toUserMessage(error));
    }
    id = e.expenseId;
  } else {
    const { data, error } = await supabase.rpc("create_expense", { p_group_id: e.groupId, ...common });
    if (error || typeof data !== "string") {
      logServerError("createExpense", error);
      return fail(toUserMessage(error));
    }
    id = data;
  }
  revalidatePath(`/groups/${e.groupId}`, "layout");
  revalidatePath("/");
  revalidatePath("/analytics");
  return { ok: true, data: { id }, message: e.expenseId ? "Expense updated." : "Expense added." };
}

export async function deleteExpense(groupId: unknown, expenseId: unknown): Promise<ActionResult> {
  const g = uuidSchema.safeParse(groupId);
  const x = uuidSchema.safeParse(expenseId);
  if (!g.success || !x.success) return fail("That expense wasn't found.");
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) return fail("Please sign in again.");
  const { error } = await supabase.rpc("delete_expense", { p_expense_id: x.data });
  if (error) {
    logServerError("deleteExpense", error);
    return fail(toUserMessage(error));
  }
  revalidatePath(`/groups/${g.data}`, "layout");
  revalidatePath("/");
  revalidatePath("/analytics");
  return { ok: true, data: undefined, message: "Expense deleted." };
}
