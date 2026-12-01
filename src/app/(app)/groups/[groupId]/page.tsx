import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Settings } from "lucide-react";
import { requireOnboarded } from "@/lib/auth";
import { LIST_CAP, loadGroup } from "@/lib/data/group";
import { uuidSchema, GROUP_TYPE_LABELS } from "@/lib/validation/schemas";
import { BackLink, SectionTitle } from "@/components/ui/page-header";
import { Money, toneOf } from "@/components/ui/money";
import { Avatar } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { ExpenseList } from "@/components/app/expense-list";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/cn";


export const metadata: Metadata = { title: "Group" };

export default async function GroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  if (!uuidSchema.safeParse(groupId).success) notFound();
  const { supabase, user } = await requireOnboarded();
  const bundle = await loadGroup(supabase, groupId, user.id);
  if (!bundle) notFound();
  const { group, members } = bundle;
  const me = members.find((m) => m.userId === user.id);
  const myNet = me?.net ?? 0;
  const active = members.filter((m) => m.status === "active");
  const former = members.filter((m) => m.status === "removed");

  return (
    <div>
      <BackLink href="/" label="Groups" />
      <div className="mt-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{group.name}</h1>
          <p className="text-sm text-muted">
            {GROUP_TYPE_LABELS[group.group_type]} · {active.length} {active.length === 1 ? "member" : "members"}
            {group.status === "archived" ? " · Archived" : ""}
          </p>
        </div>
        <Link href={`/groups/${groupId}/settings`} aria-label="Group settings" className={cn(buttonVariants({ variant: "ghost", size: "icon" }))}>
          <Settings size={20} aria-hidden />
        </Link>
      </div>

      <section aria-label="Your balance" className="border-b border-border py-6">
        <p className="text-4xl">
          {myNet === 0 ? "You're settled up" : myNet < 0 ? (
            <>You owe <Money paise={-myNet} tone="owe" hideZeroPaise /></>
          ) : (
            <>You&apos;re owed <Money paise={myNet} tone="owed" hideZeroPaise /></>
          )}
        </p>
        <dl className="mt-4 flex gap-8 text-sm">
          <div><dt className="text-muted">Total spent</dt><dd><Money paise={bundle.totalSpentPaise} /></dd></div>
          <div><dt className="text-muted">Expenses</dt><dd className="money">{bundle.expenseCount}</dd></div>
        </dl>
      </section>

      <section aria-label="Your trip spend" className="border-b border-border py-5">
        <p className="text-sm text-muted">Your {group.group_type === "trip" ? "trip" : "group"} spend</p>
        <p className="mt-1 text-2xl">
          <Money paise={bundle.tripSpend.sharedPaise + bundle.tripSpend.personalPaise} />
        </p>
        <p className="mt-1 text-sm text-muted">
          <Money paise={bundle.tripSpend.sharedPaise} /> shared · <Money paise={bundle.tripSpend.personalPaise} /> personal
        </p>
      </section>

      <div className="flex gap-3 py-5">
        {group.status === "active" ? (
          <Link href={`/groups/${groupId}/expenses/new`} className={cn(buttonVariants(), "flex-1 md:flex-none")}>Add expense</Link>
        ) : null}
        <Link href={`/groups/${groupId}/settle`} className={cn(buttonVariants({ variant: "secondary" }), "flex-1 md:flex-none")}>Settle up</Link>
      </div>
      <div className="flex gap-4 text-sm">
        <Link href={`/groups/${groupId}/expenses`} className="underline">All expenses</Link>
        <Link href={`/groups/${groupId}/analytics`} className="underline">Analytics</Link>
      </div>

      <SectionTitle>Recent expenses</SectionTitle>
      <ExpenseList bundle={bundle} expenses={bundle.expenses} viewerId={user.id} />
      {bundle.expenses.length > 0 ? (
        <p className="mt-2 text-sm"><Link href={`/groups/${groupId}/expenses`} className="underline">Search and filter all expenses</Link></p>
      ) : null}

      <SectionTitle>Members and balances</SectionTitle>
      <ul className="divide-y divide-border border-y border-border">
        {active.map((m) => (
          <li key={m.userId} className="flex items-center gap-3 py-3">
            <Avatar name={m.fullName} url={m.avatarUrl} />
            <div className="min-w-0 flex-1">
              <p className="truncate">
                {m.userId === user.id ? "You" : m.fullName}
                {m.role === "admin" ? <span className="ml-2 text-xs text-muted">Admin</span> : null}
              </p>
              <p className="text-xs text-muted">
                Paid <Money paise={m.paid} /> · Share <Money paise={m.owed} />
              </p>
            </div>
            <div className="text-right">
              <Money paise={m.net} tone={toneOf(m.net)} plusSign />
              <p className="text-xs text-muted">{m.net < 0 ? "owes" : m.net > 0 ? "is owed" : "settled"}</p>
            </div>
          </li>
        ))}
      </ul>
      <SectionTitle>Settlements</SectionTitle>
      {bundle.settlements.length === 0 ? (
        <p className="border-y border-border py-5 text-sm text-muted">No payments recorded yet.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {bundle.settlements.map((s) => {
            const nm = (id: string) => (id === user.id ? "You" : (bundle.names.get(id) ?? "Someone"));
            return (
              <li key={s.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate">{nm(s.paid_by)} paid {nm(s.paid_to)}</p>
                  <p className="text-sm text-muted">
                    {formatDate(s.settled_on)}{s.created_by !== s.paid_by ? ` · recorded by ${nm(s.created_by)}` : ""}{s.notes ? ` · ${s.notes}` : ""}
                  </p>
                </div>
                <Money paise={s.amount_paise} />
              </li>
            );
          })}
        </ul>
      )}
      {bundle.settlements.length >= LIST_CAP ? <p className="mt-2 text-sm text-muted">Showing the newest {LIST_CAP} payments.</p> : null}

      {former.length ? (
        <p className="mt-3 text-sm text-muted">Former members: {former.map((m) => m.fullName).join(", ")}</p>
      ) : null}
    </div>
  );
}
