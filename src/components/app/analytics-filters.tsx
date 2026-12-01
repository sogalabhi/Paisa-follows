import Link from "next/link";
import { Input, Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { CATEGORY_LABELS, EXPENSE_CATEGORIES } from "@/lib/validation/schemas";
import { analyticsActiveCount, type AnalyticsFilters } from "@/lib/analytics/filters";

const label = "mb-1 block text-xs font-semibold text-muted";

/** A plain GET form, one row of controls above the charts. The URL is the state. */
export function AnalyticsFiltersForm({
  action, filters: f, members, groups, memberLabel = "Member",
}: {
  action: string; filters: AnalyticsFilters;
  members: { userId: string; name: string }[];
  groups?: { id: string; name: string }[];
  memberLabel?: string;
}) {
  const n = analyticsActiveCount(f);
  return (
    <form method="get" action={action} className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div>
          <label htmlFor="from" className={label}>From</label>
          <Input id="from" type="date" name="from" defaultValue={f.from ?? ""} />
        </div>
        <div>
          <label htmlFor="to" className={label}>To</label>
          <Input id="to" type="date" name="to" defaultValue={f.to ?? ""} />
        </div>
        <div>
          <label htmlFor="category" className={label}>Category</label>
          <Select id="category" name="category" defaultValue={f.category ?? ""}>
            <option value="">All</option>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </Select>
        </div>
        <div>
          <label htmlFor="member" className={label}>{memberLabel}</label>
          <Select id="member" name="member" defaultValue={f.member ?? ""}>
            <option value="">Everyone</option>
            {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
          </Select>
        </div>
        {groups ? (
          <div className="col-span-2 md:col-span-4">
            <label htmlFor="group" className={label}>Group</label>
            <Select id="group" name="group" defaultValue={f.group ?? ""}>
              <option value="">All my groups</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </Select>
          </div>
        ) : null}
      </div>
      <div className="flex items-center gap-4">
        <Button type="submit">Apply</Button>
        {n > 0 ? <Link href={action} className="text-sm underline">Clear</Link> : null}
      </div>
    </form>
  );
}
