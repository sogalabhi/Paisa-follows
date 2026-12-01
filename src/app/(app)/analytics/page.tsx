import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { loadCoMembers, loadMyAnalytics } from "@/lib/data/history";
import type { GroupSummary } from "@/lib/data/group";
import { analyticsActiveCount, parseAnalyticsParams } from "@/lib/analytics/filters";
import { categoryRows, dailySeries } from "@/lib/analytics/shape";
import type { RawParams } from "@/lib/history/params";
import { CATEGORY_LABELS, type ExpenseCategory } from "@/lib/validation/schemas";
import { formatDate } from "@/lib/format";
import { logServerError } from "@/lib/errors";
import { buttonVariants } from "@/components/ui/button";
import { AnalyticsFiltersForm } from "@/components/app/analytics-filters";
import { PagerLink, PendingNav, PendingResults } from "@/components/app/pending-nav";
import { AnalyticsView } from "@/components/app/analytics-view";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Analytics" };

export default async function OverallAnalytics({ searchParams }: { searchParams: Promise<RawParams> }) {
  const filters = parseAnalyticsParams(await searchParams, { allowGroup: true });
  const { supabase, user } = await requireUser();
  // Without a ?group= everything runs in one round trip. With one, the group list is read first so a group that
  // is not mine can be dropped (the analytics RPC would raise for it) instead of producing an error page.
  const sumsP = supabase.rpc("my_group_summaries");
  let safeGroup: string | undefined;
  let sums, error, data, people;
  if (filters.group) {
    ({ data: sums, error } = await sumsP);
    const mine = ((sums ?? []) as GroupSummary[]).some((g) => g.group_id === filters.group);
    safeGroup = mine ? filters.group : undefined;
    [data, people] = await Promise.all([loadMyAnalytics(supabase, { ...filters, group: safeGroup }), loadCoMembers(supabase, safeGroup ?? null, user.id)]);
  } else {
    let res;
    [res, data, people] = await Promise.all([sumsP, loadMyAnalytics(supabase, filters), loadCoMembers(supabase, null, user.id)]);
    ({ data: sums, error } = res);
  }
  if (error) logServerError("analytics.groups", error);
  const groups = ((sums ?? []) as GroupSummary[]).map((g) => ({ id: g.group_id, name: g.name }));
  const safe = { ...filters, group: safeGroup };
  const active = analyticsActiveCount(safe) > 0;

  return (
    <PendingNav>
      <h1 className="mb-1 text-2xl font-semibold">Analytics</h1>
      <p className="mb-5 text-sm text-muted">
        Your spending across groups: your share of shared expenses plus your personal expenses. Only you can see this page.
      </p>
      <AnalyticsFiltersForm action="/analytics" filters={safe} members={people} groups={groups} memberLabel="Spent with" />
      <PendingResults>
      <AnalyticsView
        totalLabel="Your spending"
        totalPaise={data.total_paise}
        expenseCount={data.expense_count}
        sharedPaise={data.shared_paise}
        personalPaise={data.personal_paise}
        categories={categoryRows(data.categories)}
        days={dailySeries(data.daily)}
        compareTitle="By group"
        compareNote="Paid is what you paid in that group. Consumed is what you used, shared and personal. Net is paid minus consumed, before any settlements."
        compareFirstColumn="Group"
        compare={data.groups.map((g) => ({ label: g.name, paid: g.paid_paise, consumed: g.consumed_paise, net: g.net_paise }))}
        recent={data.recent.map((r) => ({
          id: r.id, title: r.description, paise: r.mine_paise, personal: r.is_personal,
          href: `/groups/${r.group_id}/expenses`,
          sub: `${r.group_name} · ${formatDate(r.expense_date)} · ${CATEGORY_LABELS[r.category as ExpenseCategory] ?? "Others"}`,
        }))}
        empty={
          <>
            <p className="text-lg">{active ? "Nothing matches these filters." : "No spending to show yet."}</p>
            <p className="mt-1 text-muted">
              {active ? "Try a wider date range or clear a filter." : "Add expenses in a group and your spending shows up here."}
            </p>
            <div className="mt-4">
              {active ? <PagerLink href="/analytics" className="text-sm underline">Clear filters</PagerLink>
                : <Link href="/" className={cn(buttonVariants())}>Go to Groups</Link>}
            </div>
          </>
        }
      />
      </PendingResults>
    </PendingNav>
  );
}
