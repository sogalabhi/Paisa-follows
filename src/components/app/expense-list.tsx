import Link from "next/link";
import type { ExpenseRow, GroupBundle } from "@/lib/data/group";
import { Money } from "@/components/ui/money";
import { buttonVariants } from "@/components/ui/button";
import { DeleteExpense } from "./delete-expense";
import { CATEGORY_LABELS, STORED_SPLIT_LABELS, type ExpenseCategory } from "@/lib/validation/schemas";
import { bpToPercentString } from "@/lib/money";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/cn";

function myPosition(e: ExpenseRow, me: string): { label: string; paise: number; tone: "owe" | "owed" | "neutral" } {
  if (e.is_personal) return { label: "Only you", paise: 0, tone: "neutral" };
  const share = e.splits.find((s) => s.user_id === me)?.amount_paise ?? 0;
  if (e.paid_by === me) {
    const lent = e.amount_paise - share;
    return lent > 0 ? { label: "You lent", paise: lent, tone: "owed" } : { label: "You paid for yourself", paise: 0, tone: "neutral" };
  }
  return share > 0 ? { label: "You owe", paise: share, tone: "owe" } : { label: "Not involved", paise: 0, tone: "neutral" };
}

function inputNote(e: ExpenseRow, s: ExpenseRow["splits"][number]): string {
  if (s.input_value === null) return "";
  if (e.split_method === "percentage") return `${bpToPercentString(s.input_value)}%`;
  if (e.split_method === "shares") return `${s.input_value} ${s.input_value === 1 ? "share" : "shares"}`;
  return "";
}

export function ExpenseList({
  bundle, expenses, viewerId, empty,
}: { bundle: GroupBundle; expenses: ExpenseRow[]; viewerId: string; empty?: React.ReactNode }) {
  const { names, viewerIsAdmin, group } = bundle;
  const activeIds = new Set(bundle.members.filter((m) => m.status === "active").map((m) => m.userId));
  const name = (id: string) => (id === viewerId ? "You" : (names.get(id) ?? "Someone"));

  if (expenses.length === 0) {
    return (
      empty ?? (
        <div className="border-y border-border py-8">
          <p>No expenses yet.</p>
          <p className="mt-1 text-sm text-muted">Add the first one and Paisa Follows keeps track of who owes whom.</p>
        </div>
      )
    );
  }
  return (
    <>
      <ul className="divide-y divide-border border-y border-border">
        {expenses.map((e) => {
          const pos = myPosition(e, viewerId);
          const canEdit = (e.created_by === viewerId || viewerIsAdmin) && group.status === "active";
          const involvesFormer = !activeIds.has(e.paid_by) || e.splits.some((s) => !activeIds.has(s.user_id));
          return (
            <li key={e.id}>
              <details className="group py-3">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {e.description}
                      {e.is_personal ? <span className="ml-2 rounded-sm border border-border px-1.5 py-0.5 align-middle text-xs font-normal text-muted">Personal</span> : null}
                    </p>
                    <p className="text-sm text-muted">
                      {name(e.paid_by)} paid <Money paise={e.amount_paise} /> · {formatDate(e.expense_date)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right text-sm">
                    <span className="block text-muted">{pos.label}</span>
                    {pos.paise > 0 ? <Money paise={pos.paise} tone={pos.tone} /> : null}
                  </div>
                </summary>
                <div className="mt-3 border-t border-border pt-3 text-sm">
                  <p className="text-muted">
                    {CATEGORY_LABELS[e.category as ExpenseCategory] ?? "Others"} ·{" "}
                    {e.is_personal ? "Personal, only you can see this" : `Split ${STORED_SPLIT_LABELS[e.split_method].toLowerCase()}`}
                  </p>
                  <ul className={cn("mt-2 space-y-1", e.is_personal && "hidden")}>
                    {e.splits.map((s) => (
                      <li key={s.user_id} className="flex justify-between gap-3">
                        <span>{name(s.user_id)} <span className="text-muted">{inputNote(e, s)}</span></span>
                        <Money paise={s.amount_paise} />
                      </li>
                    ))}
                  </ul>
                  {e.notes ? <p className="mt-3 whitespace-pre-wrap text-muted">{e.notes}</p> : null}
                  <p className="mt-3 text-xs text-muted">
                    Added by {name(e.created_by)}
                    {e.updated_by ? ` · edited by ${name(e.updated_by)}` : ""}
                  </p>
                  {canEdit ? (
                    <div className="mt-3 flex gap-2">
                      {involvesFormer ? (
                        <p className="text-xs text-muted">Involves a former member, so it can&apos;t be changed.</p>
                      ) : (
                        <>
                          <Link href={`/groups/${group.id}/expenses/${e.id}/edit`} className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>Edit</Link>
                          <DeleteExpense groupId={group.id} expenseId={e.id} description={e.description} />
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}
