import type { Metadata } from "next";
import Link from "next/link";
import { requireOnboarded } from "@/lib/auth";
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
  const { supabase, user } = await requireOnboarded();
  const { data: sums, error } = await supabase.rpc("my_group_summaries");
  if (error) logServerError("analytics.groups", error);
  const groups = ((sums ?? []) as GroupSummary[]).map((g) => ({ id: g.group_id, name: g.name }));
  // a ?group= that is not one of mine is dropped instead of producing an error page
  const safe = { ...filters, group: filters.group && groups.some((g) => g.id === filters.group) ? filters.group : undefined };
  const [data, people] = await Promise.all([
    loadMyAnalytics(supabase, safe),
    loadCoMembers(supabase, (safe.group ? [safe.group] : groups.map((g) => g.id)), user.id),
  ]);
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
