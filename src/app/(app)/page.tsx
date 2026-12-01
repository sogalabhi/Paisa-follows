import Link from "next/link";
import { Plus } from "lucide-react";
import { requireOnboarded } from "@/lib/auth";
import { Money, toneOf } from "@/components/ui/money";
import { buttonVariants } from "@/components/ui/button";
import { GROUP_TYPE_LABELS } from "@/lib/validation/schemas";
import type { GroupSummary } from "@/lib/data/group";
import { logServerError } from "@/lib/errors";
import { cn } from "@/lib/cn";

export default async function Home() {
  const { supabase } = await requireOnboarded();
  const { data, error } = await supabase.rpc("my_group_summaries");
  if (error) logServerError("home.summaries", error);
  const groups = (data ?? []) as GroupSummary[];

  const owe = groups.reduce((a, g) => a + (g.my_net_paise < 0 ? -g.my_net_paise : 0), 0);
  const owed = groups.reduce((a, g) => a + (g.my_net_paise > 0 ? g.my_net_paise : 0), 0);
  const net = owed - owe;

  return (
    <div>
      {error ? <p role="alert" className="mb-4 text-sm text-owe">We couldn&apos;t load your groups. Please refresh.</p> : null}
      <section aria-label="Your balance" className="pb-6">
        <p className="text-sm text-muted">Overall</p>
        <p className="mt-1 text-4xl">
          {net === 0 ? (
            <span>{groups.length ? "You're all settled up" : "No balances yet"}</span>
          ) : net < 0 ? (
            <>You owe <Money paise={owe - owed} tone="owe" hideZeroPaise /></>
          ) : (
            <>You&apos;re owed <Money paise={owed - owe} tone="owed" hideZeroPaise /></>
          )}
        </p>
        {owe > 0 && owed > 0 ? (
          <p className="mt-2 text-sm text-muted">
            You owe <Money paise={owe} tone="owe" /> in some groups and are owed <Money paise={owed} tone="owed" /> in others.
          </p>
        ) : null}
      </section>

      <div className="flex items-center justify-between border-b border-border pb-2">
        <h1 className="text-sm font-semibold uppercase tracking-wide text-muted">Your groups</h1>
        <Link href="/groups/new" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}><Plus size={16} aria-hidden /> New group</Link>
      </div>

      {groups.length === 0 ? (
        <div className="py-10">
          <p className="text-lg">No groups yet.</p>
          <p className="mt-1 text-muted">Create a group for a trip, your flat, or friends, then add expenses.</p>
          <Link href="/groups/new" className={cn(buttonVariants(), "mt-5")}>Create your first group</Link>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {groups.map((g) => (
            <li key={g.group_id}>
              <Link href={`/groups/${g.group_id}`} className="flex items-center justify-between gap-3 py-4 hover:bg-surface-alt">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{g.name}</p>
                  <p className="text-sm text-muted">
                    {GROUP_TYPE_LABELS[g.group_type]} · {g.member_count} {g.member_count === 1 ? "member" : "members"}
                    {g.status === "archived" ? " · Archived" : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right text-sm">
                  {g.my_net_paise === 0 ? (
                    <span className="text-muted">Settled up</span>
                  ) : (
                    <>
                      <span className="block text-muted">{g.my_net_paise < 0 ? "You owe" : "You're owed"}</span>
                      <Money paise={Math.abs(g.my_net_paise)} tone={toneOf(g.my_net_paise)} />
                    </>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
