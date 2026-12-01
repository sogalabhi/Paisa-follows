import Link from "next/link";
import { Money, toneOf } from "@/components/ui/money";
import { SectionTitle } from "@/components/ui/page-header";
import { CATEGORY_SHADES } from "@/lib/analytics/palette";
import {
  CategoryBars, CategoryDonut, CumulativeLine, DailyBars, PaidConsumedBars,
} from "@/components/app/charts";
import { CATEGORY_LABELS } from "@/lib/validation/schemas";
import { formatDate } from "@/lib/format";
import type { CategoryRow, DayPoint } from "@/lib/analytics/shape";

export interface CompareItem { label: string; paid: number; consumed: number; net: number }
export interface RecentItem { id: string; title: string; sub: string; paise: number; personal?: boolean; href?: string }

export interface AnalyticsViewProps {
  totalLabel: string;
  totalPaise: number;
  expenseCount: number;
  sharedPaise?: number;
  personalPaise?: number;
  categories: CategoryRow[];
  days: DayPoint[];
  compareTitle: string;
  compareNote: string;
  compareFirstColumn: string;
  compare: CompareItem[];
  recent: RecentItem[];
  /** Shown instead of the charts when nothing matches (so empty never looks like a broken page). */
  empty: React.ReactNode;
}

/** Server component: lays out numbers and hands plain data to the client chart components. */
export function AnalyticsView(p: AnalyticsViewProps) {
  if (p.expenseCount === 0) {
    return <div className="mt-8 border-y border-border py-10">{p.empty}</div>;
  }
  const top = p.categories.slice(0, 3);
  return (
    <div>
      <section aria-label="Summary" className="mt-8 border-b border-border pb-6">
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          <div>
            <dt className="text-sm text-muted">{p.totalLabel}</dt>
            <dd className="text-3xl"><Money paise={p.totalPaise} hideZeroPaise /></dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Expenses</dt>
            <dd className="money text-3xl">{p.expenseCount}</dd>
          </div>
        </dl>
        {p.sharedPaise !== undefined && p.personalPaise !== undefined ? (
          <p className="mt-3 text-sm text-muted">
            <Money paise={p.sharedPaise} /> shared · <Money paise={p.personalPaise} /> personal
          </p>
        ) : null}
        {top.length ? (
          <p className="mt-3 text-sm">
            <span className="text-muted">Top categories </span>
            {top.map((c, i) => (
              <span key={c.category}>{i ? " · " : ""}{CATEGORY_LABELS[c.category]} {c.percentLabel}</span>
            ))}
          </p>
        ) : null}
      </section>

      {p.categories.length ? (
        <>
          <SectionTitle>Categories</SectionTitle>
          <div className="grid gap-6 md:grid-cols-2 md:items-center">
            <CategoryDonut rows={p.categories} totalPaise={p.categories.reduce((a, c) => a + c.totalPaise, 0)} />
            <ul className="divide-y divide-border border-y border-border">
              {p.categories.map((c) => (
                <li key={c.category} className="flex items-center gap-3 py-2.5 text-sm">
                  <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-sm border border-border" style={{ background: CATEGORY_SHADES[c.category] }} />
                  <span className="min-w-0 flex-1 truncate">{CATEGORY_LABELS[c.category]}</span>
                  <Money paise={c.totalPaise} />
                  <span className="money w-10 text-right text-muted">{c.percentLabel}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-6"><CategoryBars rows={p.categories} /></div>
        </>
      ) : null}

      {p.days.length ? (
        <>
          <SectionTitle>Daily spending</SectionTitle>
          <DailyBars points={p.days} />
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-muted">Show as a table</summary>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {p.days.filter((d) => d.totalPaise > 0).map((d) => (
                <li key={d.date} className="flex justify-between py-2"><span>{formatDate(d.date)}</span><Money paise={d.totalPaise} /></li>
              ))}
            </ul>
          </details>

          <SectionTitle>Cumulative spending</SectionTitle>
          <CumulativeLine points={p.days} />
        </>
      ) : null}

      {p.compare.length ? (
        <>
          <SectionTitle>{p.compareTitle}</SectionTitle>
          <p className="mb-3 text-sm text-muted">{p.compareNote}</p>
          <PaidConsumedBars rows={p.compare.map((c) => ({ label: c.label, paidPaise: c.paid, consumedPaise: c.consumed }))} />
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-y border-border text-left text-muted">
                  <th scope="col" className="py-2 pr-3 font-normal">{p.compareFirstColumn}</th>
                  <th scope="col" className="py-2 pr-3 text-right font-normal">Paid</th>
                  <th scope="col" className="py-2 pr-3 text-right font-normal">Consumed</th>
                  <th scope="col" className="py-2 text-right font-normal">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border border-b border-border">
                {p.compare.map((c) => (
                  <tr key={c.label}>
                    <th scope="row" className="max-w-24 truncate py-2.5 pr-2 sm:max-w-40 text-left font-normal">{c.label}</th>
                    <td className="py-2.5 pr-2 text-right"><Money paise={c.paid} hideZeroPaise /></td>
                    <td className="py-2.5 pr-2 text-right"><Money paise={c.consumed} hideZeroPaise /></td>
                    <td className="py-2.5 text-right"><Money paise={c.net} tone={toneOf(c.net)} plusSign hideZeroPaise /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {p.recent.length ? (
        <>
          <SectionTitle>Recent expenses</SectionTitle>
          <ul className="divide-y divide-border border-y border-border">
            {p.recent.map((r) => {
              const body = (
                <>
                  <div className="min-w-0">
                    <p className="truncate">
                      {r.title}
                      {r.personal ? <span className="ml-2 rounded-sm border border-border px-1.5 py-0.5 align-middle text-xs text-muted">Personal</span> : null}
                    </p>
                    <p className="text-sm text-muted">{r.sub}</p>
                  </div>
                  <Money paise={r.paise} />
                </>
              );
              return (
                <li key={r.id}>
                  {r.href ? <Link href={r.href} className="flex items-start justify-between gap-3 py-3 hover:bg-surface-alt">{body}</Link>
                    : <div className="flex items-start justify-between gap-3 py-3">{body}</div>}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}
