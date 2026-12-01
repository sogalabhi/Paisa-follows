import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { loadGroup } from "@/lib/data/group";
import { searchExpenses } from "@/lib/data/history";
import { PAGE_SIZE, activeFilterCount, historyQuery, parseHistoryParams } from "@/lib/history/filters";
import type { RawParams } from "@/lib/history/params";
import { uuidSchema } from "@/lib/validation/schemas";
import { BackLink } from "@/components/ui/page-header";
import { Money } from "@/components/ui/money";
import { ExpenseList } from "@/components/app/expense-list";
import { HistoryFiltersForm } from "@/components/app/history-filters";
import { PagerLink, PendingNav, PendingResults } from "@/components/app/pending-nav";
import { ExportCsvButton } from "@/components/app/export-csv-button";

export const metadata: Metadata = { title: "All expenses" };

export default async function ExpenseHistory({
  params, searchParams,
}: { params: Promise<{ groupId: string }>; searchParams: Promise<RawParams> }) {
  const { groupId } = await params;
  if (!uuidSchema.safeParse(groupId).success) notFound();
  const filters = parseHistoryParams(await searchParams);
  const { supabase, user } = await requireUser();
  // One round trip: the search RPC raises for a non-member, so its failure is only used once the group is known to exist.
  const [bundle, result] = await Promise.all([
    loadGroup(supabase, groupId, user.id),
    searchExpenses(supabase, groupId, filters).catch(() => null),
  ]);
  if (!bundle) notFound();
  if (!result) throw new Error("history load failed");

  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
  const page = Math.min(filters.page, pages);
  const active = activeFilterCount(filters);
  const link = (p: number) => {
    const qs = historyQuery({ ...filters, page: p }, { page: true });
    return `/groups/${groupId}/expenses${qs ? `?${qs}` : ""}`;
  };
  const exportQs = historyQuery(filters);
  const members = bundle.members.map((m) => ({ userId: m.userId, name: m.status === "removed" ? `${m.fullName} (left)` : m.fullName }));

  // a page past the end (stale link) shows the last page instead of an empty list
  const rows = page === filters.page ? result.rows : (await searchExpenses(supabase, groupId, { ...filters, page })).rows;

  return (
    <PendingNav>
      <BackLink href={`/groups/${groupId}`} label={bundle.group.name} />
      <h1 className="mb-4 mt-2 text-2xl font-semibold">All expenses</h1>
      <HistoryFiltersForm groupId={groupId} filters={filters} members={members} viewerId={user.id} />

      <PendingResults>
      <div className="mt-5 flex items-end justify-between gap-3 border-b border-border pb-2">
        <p className="text-sm text-muted">
          {result.total} {result.total === 1 ? "expense" : "expenses"}
          {active > 0 ? " match" : ""}
          {result.total > 0 ? <> · <Money paise={result.sharedPaise} /> shared</> : null}
        </p>
        <ExportCsvButton href={`/groups/${groupId}/export${exportQs ? `?${exportQs}` : ""}`} />
      </div>

      <ExpenseList
        bundle={bundle} expenses={rows} viewerId={user.id}
        empty={
          <div className="border-b border-border py-8">
            <p>{active > 0 ? "No expenses match these filters." : "No expenses yet."}</p>
            <p className="mt-1 text-sm text-muted">
              {active > 0 ? "Try removing a filter or widening the dates." : "Add the first one and it shows up here."}
            </p>
            {active > 0 ? <PagerLink href={`/groups/${groupId}/expenses`} className="mt-3 inline-block text-sm underline">Clear filters</PagerLink> : null}
          </div>
        }
      />

      {pages > 1 ? (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <PagerLink href={link(page - 1)} className="underline">Previous</PagerLink> : <span />}
          <span className="text-muted">Page {page} of {pages}</span>
          {page < pages ? <PagerLink href={link(page + 1)} className="underline">Next</PagerLink> : <span />}
        </nav>
      ) : null}
      </PendingResults>
    </PendingNav>
  );
}
