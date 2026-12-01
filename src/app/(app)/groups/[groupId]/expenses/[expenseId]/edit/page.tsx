import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireOnboarded } from "@/lib/auth";
import { loadExpense, loadGroup } from "@/lib/data/group";
import { uuidSchema } from "@/lib/validation/schemas";
import { BackLink } from "@/components/ui/page-header";
import { ExpenseForm, type ExpenseFormInitial } from "@/components/app/expense-form";
import { bpToPercentString, paiseToInput } from "@/lib/money";

export const metadata: Metadata = { title: "Edit expense" };

export default async function EditExpense({ params }: { params: Promise<{ groupId: string; expenseId: string }> }) {
  const { groupId, expenseId } = await params;
  if (!uuidSchema.safeParse(groupId).success || !uuidSchema.safeParse(expenseId).success) notFound();
  const { supabase, user } = await requireOnboarded();
  const bundle = await loadGroup(supabase, groupId, user.id);
  if (!bundle) notFound();
  const expense = await loadExpense(supabase, groupId, expenseId);
  if (!expense) notFound();

  const active = bundle.members.filter((m) => m.status === "active");
  const activeIds = new Set(active.map((m) => m.userId));
  const canEdit = expense.created_by === user.id || bundle.viewerIsAdmin;
  const involvesFormer = !activeIds.has(expense.paid_by) || expense.splits.some((s) => !activeIds.has(s.user_id));
  const back = <BackLink href={`/groups/${groupId}`} label={bundle.group.name} />;

  if (!canEdit || involvesFormer || bundle.group.status === "archived") {
    return (
      <div className="max-w-md">
        {back}
        <h1 className="mb-3 mt-2 text-2xl font-semibold">Edit expense</h1>
        <p className="text-muted">
          {!canEdit
            ? "Only the person who added this expense, or a group admin, can edit it."
            : involvesFormer
              ? "This expense involves someone who left the group. Add them back to the group to change it."
              : "This group is archived, so expenses can't be changed."}
        </p>
      </div>
    );
  }

  const selected: Record<string, string> = {};
  // a personal expense has no split to show: start the (hidden) group split as "everyone, equally"
  if (expense.is_personal) for (const m of active) selected[m.userId] = "";
  else for (const s of expense.splits) {
    const v = s.input_value;
    selected[s.user_id] =
      expense.split_method === "percentage" && v !== null ? bpToPercentString(v)
        : expense.split_method === "shares" && v !== null ? String(v)
          : expense.split_method === "custom" ? paiseToInput(s.amount_paise) : "";
  }
  const initial: ExpenseFormInitial = {
    description: expense.description, amount: paiseToInput(expense.amount_paise), paidBy: expense.paid_by,
    category: expense.category as ExpenseFormInitial["category"], date: expense.expense_date, notes: expense.notes ?? "",
    method: expense.split_method === "personal" ? "equal" : expense.split_method, personal: expense.is_personal, selected,
  };
  const members = active.map((m) => ({ userId: m.userId, name: m.fullName }));
  return (
    <div className="max-w-md">
      {back}
      <h1 className="mb-5 mt-2 text-2xl font-semibold">Edit expense</h1>
      <ExpenseForm groupId={groupId} expenseId={expenseId} members={members} currentUserId={user.id} initial={initial} />
    </div>
  );
}
