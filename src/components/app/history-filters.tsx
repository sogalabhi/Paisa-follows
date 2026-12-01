import { FilterForm, FilterSubmit, PagerLink } from "@/components/app/pending-nav";
import { Input, Select } from "@/components/ui/field";
import { SORT_LABELS, HISTORY_SORTS, activeFilterCount, type HistoryFilters } from "@/lib/history/filters";
import { CATEGORY_LABELS, EXPENSE_CATEGORIES, SPLIT_METHODS, SPLIT_METHOD_LABELS } from "@/lib/validation/schemas";
import { paiseToInput } from "@/lib/money";

interface Props {
  groupId: string;
  filters: HistoryFilters;
  members: { userId: string; name: string }[];
  viewerId: string;
}

const label = "mb-1 block text-xs font-semibold text-muted";

/**
 * A plain GET form: the URL is the state, so filtered views are shareable and survive a refresh.
 * Server-rendered, no client JavaScript.
 */
export function HistoryFiltersForm({ groupId, filters: f, members, viewerId }: Props) {
  const n = activeFilterCount(f);
  const person = (m: { userId: string; name: string }) => (m.userId === viewerId ? "You" : m.name);
  return (
    <FilterForm action={`/groups/${groupId}/expenses`} className="space-y-3">
      <div className="flex gap-2">
        <Input type="search" name="q" defaultValue={f.q ?? ""} placeholder="Search descriptions" maxLength={100} aria-label="Search descriptions" />
        <FilterSubmit variant="secondary" className="shrink-0" loadingLabel="Searching…">Search</FilterSubmit>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="sort" className={label}>Sort</label>
          <Select id="sort" name="sort" defaultValue={f.sort}>
            {HISTORY_SORTS.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
          </Select>
        </div>
        <div>
          <label htmlFor="scope" className={label}>Show</label>
          <Select id="scope" name="scope" defaultValue={f.scope ?? ""}>
            <option value="">All expenses</option>
            <option value="shared">Shared only</option>
            <option value="personal">Personal only</option>
          </Select>
        </div>
      </div>

      <details className="border-y border-border py-3" open={n > (f.q ? 1 : 0) + (f.scope ? 1 : 0)}>
        <summary className="cursor-pointer text-sm font-semibold">More filters</summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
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
              <option value="">Any</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </Select>
          </div>
          <div>
            <label htmlFor="method" className={label}>Split method</label>
            <Select id="method" name="method" defaultValue={f.method ?? ""}>
              <option value="">Any</option>
              {SPLIT_METHODS.map((m) => <option key={m} value={m}>{SPLIT_METHOD_LABELS[m]}</option>)}
            </Select>
          </div>
          <div>
            <label htmlFor="paidBy" className={label}>Paid by</label>
            <Select id="paidBy" name="paidBy" defaultValue={f.paidBy ?? ""}>
              <option value="">Anyone</option>
              {members.map((m) => <option key={m.userId} value={m.userId}>{person(m)}</option>)}
            </Select>
          </div>
          <div>
            <label htmlFor="participant" className={label}>Participant</label>
            <Select id="participant" name="participant" defaultValue={f.participant ?? ""}>
              <option value="">Anyone</option>
              {members.map((m) => <option key={m.userId} value={m.userId}>{person(m)}</option>)}
            </Select>
          </div>
          <div>
            <label htmlFor="min" className={label}>Min amount (₹)</label>
            <Input id="min" name="min" inputMode="decimal" className="money" placeholder="0" defaultValue={f.min !== undefined ? paiseToInput(f.min) : ""} />
          </div>
          <div>
            <label htmlFor="max" className={label}>Max amount (₹)</label>
            <Input id="max" name="max" inputMode="decimal" className="money" placeholder="Any" defaultValue={f.max !== undefined ? paiseToInput(f.max) : ""} />
          </div>
        </div>
      </details>

      <div className="flex items-center gap-4">
        <FilterSubmit loadingLabel="Applying…">Apply</FilterSubmit>
        {n > 0 || f.sort !== "newest" ? (
          <PagerLink href={`/groups/${groupId}/expenses`} className="text-sm underline">Clear</PagerLink>
        ) : null}
      </div>
    </FilterForm>
  );
}
