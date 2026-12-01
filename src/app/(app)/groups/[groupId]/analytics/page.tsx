import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { loadGroup } from "@/lib/data/group";
import { loadGroupAnalytics } from "@/lib/data/history";
import { analyticsActiveCount, parseAnalyticsParams } from "@/lib/analytics/filters";
import { categoryRows, dailySeries } from "@/lib/analytics/shape";
import type { RawParams } from "@/lib/history/params";
import { CATEGORY_LABELS, uuidSchema, type ExpenseCategory } from "@/lib/validation/schemas";
import { formatDate } from "@/lib/format";
import { BackLink } from "@/components/ui/page-header";
import { buttonVariants } from "@/components/ui/button";
import { AnalyticsFiltersForm } from "@/components/app/analytics-filters";
import { PagerLink, PendingNav, PendingResults } from "@/components/app/pending-nav";
import { AnalyticsView } from "@/components/app/analytics-view";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Group analytics" };

export default async function GroupAnalytics({
  params, searchParams,
}: { params: Promise<{ groupId: string }>; searchParams: Promise<RawParams> }) {
  const { groupId } = await params;
  if (!uuidSchema.safeParse(groupId).success) notFound();
  const filters = parseAnalyticsParams(await searchParams, { allowGroup: false });
  const { supabase, user } = await requireUser();
  const [bundle, data] = await Promise.all([
    loadGroup(supabase, groupId, user.id),
    loadGroupAnalytics(supabase, groupId, filters).catch(() => null),
  ]);
  if (!bundle) notFound();
  if (!data) throw new Error("analytics load failed");

  const name = (id: string) => (id === user.id ? "You" : (bundle.names.get(id) ?? "Someone"));
  const members = bundle.members.map((m) => ({ userId: m.userId, name: m.userId === user.id ? "You" : m.status === "removed" ? `${m.fullName} (left)` : m.fullName }));
  const active = analyticsActiveCount(filters) > 0;
  const base = `/groups/${groupId}/analytics`;

  return (
    <PendingNav>
      <BackLink href={`/groups/${groupId}`} label={bundle.group.name} />
      <h1 className="mb-1 mt-2 text-2xl font-semibold">Analytics</h1>
      <p className="mb-5 text-sm text-muted">{bundle.group.name}. Shared expenses only: personal expenses are never part of group totals.</p>
      <AnalyticsFiltersForm action={base} filters={filters} members={members} />
      <PendingResults>
      <AnalyticsView
        totalLabel="Total spend"
        totalPaise={data.total_paise}
        expenseCount={data.expense_count}
        categories={categoryRows(data.categories)}
        days={dailySeries(data.daily)}
        compareTitle="Who paid and who used"
        compareNote="Paid is what each person put in. Consumed is their share. Net is paid minus consumed, before any settlements."
        compareFirstColumn="Member"
        compare={data.members.map((m) => ({ label: name(m.user_id), paid: m.paid_paise, consumed: m.consumed_paise, net: m.net_paise }))}
        recent={data.recent.map((r) => ({
          id: r.id, title: r.description, paise: r.amount_paise,
          sub: `${name(r.paid_by)} paid · ${formatDate(r.expense_date)} · ${CATEGORY_LABELS[r.category as ExpenseCategory] ?? "Others"}`,
        }))}
        empty={
          <>
            <p className="text-lg">{active ? "Nothing matches these filters." : "No spending to show yet."}</p>
            <p className="mt-1 text-muted">
              {active ? "Try a wider date range or clear a filter." : "Once expenses are added, you'll see where the money went."}
            </p>
            <div className="mt-4 flex gap-4">
              {active ? <PagerLink href={base} className="text-sm underline">Clear filters</PagerLink> : null}
              {!active && bundle.group.status === "active" ? (
                <Link href={`/groups/${groupId}/expenses/new`} className={cn(buttonVariants())}>Add expense</Link>
              ) : null}
            </div>
          </>
        }
      />
      </PendingResults>
    </PendingNav>
  );
}
