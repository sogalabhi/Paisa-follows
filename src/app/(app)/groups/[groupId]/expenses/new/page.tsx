import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireOnboarded } from "@/lib/auth";
import { loadGroup } from "@/lib/data/group";
import { uuidSchema } from "@/lib/validation/schemas";
import { todayIST } from "@/lib/format";
import { BackLink } from "@/components/ui/page-header";
import { ExpenseForm } from "@/components/app/expense-form";
import { initialFor } from "@/lib/expenses/form-initial";

export const metadata: Metadata = { title: "Add expense" };

export default async function NewExpense({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  if (!uuidSchema.safeParse(groupId).success) notFound();
  const { supabase, user } = await requireOnboarded();
  const bundle = await loadGroup(supabase, groupId, user.id);
  if (!bundle) notFound();
  const members = bundle.members.filter((m) => m.status === "active").map((m) => ({ userId: m.userId, name: m.fullName }));
  return (
    <div className="max-w-md">
      <BackLink href={`/groups/${groupId}`} label={bundle.group.name} />
      <h1 className="mb-5 mt-2 text-2xl font-semibold">Add expense</h1>
      {bundle.group.status === "archived" ? (
        <p className="text-muted">This group is archived, so new expenses can&apos;t be added.</p>
      ) : (
        <ExpenseForm groupId={groupId} members={members} currentUserId={user.id} initial={initialFor(members, user.id, todayIST())} />
      )}
    </div>
  );
}
