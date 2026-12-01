/**
 * Loading screens. Each one mirrors the real page's structure and spacing (same borders, row heights and
 * widths) so the content swaps in without anything moving. The app header and bottom nav are real, not skeletons.
 */
import { Skeleton, SkeletonPage } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";

/** Same height as BackLink (py-2 + one text-sm line). */
export function BackSkel() {
  return <div className="flex h-9 items-center"><Skeleton className="h-4 w-24" /></div>;
}

/** An h1 (text-2xl, 32px line) with an optional text-sm line under it. */
export function TitleSkel({ sub, className }: { sub?: boolean; className?: string }) {
  return (
    <div className={className}>
      <Skeleton className="h-7 w-48 max-w-full" />
      {sub ? <Skeleton className="mt-1.5 h-4 w-64 max-w-full" /> : null}
    </div>
  );
}

export function SectionTitleSkel() {
  return <div className="mb-2 mt-8 flex h-4 items-center"><Skeleton className="h-3.5 w-32" /></div>;
}

/** Hairline row: optional avatar circle, two text lines, right-aligned amount. */
export function RowSkel({ avatar, className }: { avatar?: boolean; className?: string }) {
  return (
    <li className={cn("flex items-center gap-3 py-3", className)}>
      {avatar ? <Skeleton className="h-9 w-9 shrink-0 rounded-full" /> : null}
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3.5 w-3/5" />
      </div>
      <div className="flex flex-col items-end gap-2">
        <Skeleton className="h-3.5 w-14" />
        <Skeleton className="h-4 w-20" />
      </div>
    </li>
  );
}

export function ListSkel({ rows = 5, avatar, rowClassName }: { rows?: number; avatar?: boolean; rowClassName?: string }) {
  return (
    <ul className="divide-y divide-border border-y border-border">
      {Array.from({ length: rows }, (_, i) => <RowSkel key={i} avatar={avatar} className={rowClassName} />)}
    </ul>
  );
}

export function FieldSkel({ tall }: { tall?: boolean }) {
  return (
    <div className="space-y-1.5">
      <Skeleton className="h-4 w-28" />
      <Skeleton className={tall ? "h-20 w-full" : "h-11 w-full"} />
    </div>
  );
}

export function ButtonSkel({ className }: { className?: string }) {
  return <Skeleton className={cn("h-11 w-full rounded-md", className)} />;
}

export function ChartSkel({ className }: { className?: string }) {
  return <Skeleton className={cn("h-56 w-full", className)} />;
}

/** Filter strip used by history and analytics (two columns on mobile, four on desktop). */
export function FiltersSkel({ fields = 4, extraWide }: { fields?: number; extraWide?: boolean }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: fields }, (_, i) => (
          <div key={i} className="space-y-1.5"><Skeleton className="h-3.5 w-12" /><Skeleton className="h-11 w-full" /></div>
        ))}
        {extraWide ? <div className="col-span-2 space-y-1.5 md:col-span-4"><Skeleton className="h-3.5 w-12" /><Skeleton className="h-11 w-full" /></div> : null}
      </div>
      <Skeleton className="h-11 w-24 rounded-md" />
    </div>
  );
}

/** Totals strip used above analytics charts. */
export function StatsSkel() {
  return (
    <div className="mt-8 flex gap-10 border-b border-border pb-6">
      <div className="space-y-2"><Skeleton className="h-4 w-20" /><Skeleton className="h-9 w-32" /></div>
      <div className="space-y-2"><Skeleton className="h-4 w-16" /><Skeleton className="h-9 w-12" /></div>
    </div>
  );
}

// ---------------------------------------------------------------- pages

export function HomeSkeleton() {
  return (
    <SkeletonPage>
      <section className="pb-6">
        <Skeleton className="h-4 w-14" />
        <Skeleton className="mt-2 h-10 w-64 max-w-full" />
      </section>
      <div className="flex items-center justify-between border-b border-border pb-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>
      <ul className="divide-y divide-border">
        {Array.from({ length: 4 }, (_, i) => <RowSkel key={i} className="py-4" />)}
      </ul>
    </SkeletonPage>
  );
}

export function GroupSkeleton() {
  return (
    <SkeletonPage>
      <BackSkel />
      <div className="mt-2 flex items-start justify-between gap-3">
        <TitleSkel sub />
        <Skeleton className="h-10 w-10 rounded-md" />
      </div>
      <section className="border-b border-border py-6">
        <Skeleton className="h-10 w-64 max-w-full" />
        <div className="mt-4 flex gap-8">
          <div className="space-y-1.5"><Skeleton className="h-4 w-20" /><Skeleton className="h-5 w-24" /></div>
          <div className="space-y-1.5"><Skeleton className="h-4 w-16" /><Skeleton className="h-5 w-8" /></div>
        </div>
      </section>
      <section className="border-b border-border py-5">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-2 h-8 w-32" />
        <Skeleton className="mt-2 h-4 w-52 max-w-full" />
      </section>
      <div className="flex gap-3 py-5">
        <Skeleton className="h-11 flex-1 rounded-md md:w-32 md:flex-none" />
        <Skeleton className="h-11 flex-1 rounded-md md:w-28 md:flex-none" />
      </div>
      <div className="flex gap-4"><Skeleton className="h-4 w-24" /><Skeleton className="h-4 w-20" /></div>
      <SectionTitleSkel />
      <ListSkel rows={5} />
      <SectionTitleSkel />
      <ListSkel rows={3} avatar />
    </SkeletonPage>
  );
}

export function HistorySkeleton() {
  return (
    <SkeletonPage>
      <BackSkel />
      <TitleSkel className="mb-4 mt-2" />
      <div className="space-y-3">
        <div className="flex gap-2"><Skeleton className="h-11 flex-1" /><Skeleton className="h-11 w-24 rounded-md" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Skeleton className="h-3.5 w-10" /><Skeleton className="h-11 w-full" /></div>
          <div className="space-y-1.5"><Skeleton className="h-3.5 w-10" /><Skeleton className="h-11 w-full" /></div>
        </div>
        <div className="border-y border-border py-3"><Skeleton className="h-5 w-28" /></div>
        <Skeleton className="h-11 w-24 rounded-md" />
      </div>
      <div className="mt-5 flex items-end justify-between gap-3 border-b border-border pb-2">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>
      <ListSkel rows={6} rowClassName="py-3" />
    </SkeletonPage>
  );
}

/** New / edit expense. */
export function ExpenseFormSkeleton({ title }: { title: string }) {
  return (
    <SkeletonPage className="max-w-md">
      <BackSkel />
      <h1 className="mb-5 mt-2 text-2xl font-semibold">{title}</h1>
      <div className="space-y-5">
        <Skeleton className="h-10 w-full rounded-md" />
        <div className="space-y-1.5"><Skeleton className="h-4 w-24" /><Skeleton className="h-14 w-full" /></div>
        <FieldSkel />
        <div className="grid grid-cols-2 gap-3"><FieldSkel /><FieldSkel /></div>
        <FieldSkel />
        <FieldSkel />
        <div className="space-y-3 border-t border-border pt-5">
          <Skeleton className="h-4 w-12" />
          <Skeleton className="h-10 w-full rounded-md" />
          <ul className="divide-y divide-border border-y border-border">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 py-2.5">
                <Skeleton className="h-5 w-5" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-4 w-20" />
              </li>
            ))}
          </ul>
        </div>
        <ButtonSkel />
      </div>
    </SkeletonPage>
  );
}

export function SettleSkeleton() {
  return (
    <SkeletonPage className="max-w-md">
      <BackSkel />
      <h1 className="mb-1 mt-2 text-2xl font-semibold">Settle up</h1>
      <div className="mb-5 space-y-1.5"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div>
      <ul className="divide-y divide-border border-y border-border">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="py-4">
            <div className="flex items-baseline justify-between gap-3"><Skeleton className="h-4 w-40" /><Skeleton className="h-6 w-24" /></div>
            <div className="mt-3 flex items-center gap-2"><Skeleton className="h-8 w-40" /><Skeleton className="h-9 w-20 rounded-md" /></div>
            <Skeleton className="mt-3 h-9 w-32 rounded-md" />
          </li>
        ))}
      </ul>
    </SkeletonPage>
  );
}

/** Invite link block in group settings: help text, link field, two buttons, the on/off row and "Reset link". */
export function InviteSkel() {
  return (
    <div>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="mt-1.5 h-4 w-2/3" />
      <Skeleton className="mt-3 h-11 w-full" />
      <div className="mt-3 flex gap-3"><ButtonSkel className="flex-1" /><ButtonSkel className="flex-1" /></div>
      <div className="mt-4 flex h-[69px] items-center justify-between border-y border-border">
        <div className="space-y-2"><Skeleton className="h-4 w-24" /><Skeleton className="h-3.5 w-52" /></div>
        <Skeleton className="h-7 w-12 rounded-full" />
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <SkeletonPage className="max-w-md">
      <BackSkel />
      <h1 className="mb-2 mt-2 text-2xl font-semibold">Group settings</h1>
      <div className="space-y-5">
        <FieldSkel /><FieldSkel /><FieldSkel tall />
        <ButtonSkel className="md:w-36" />
      </div>
      <SectionTitleSkel />
      <ListSkel rows={3} avatar />
      <SectionTitleSkel />
      <InviteSkel />
    </SkeletonPage>
  );
}

export function AnalyticsSkeleton({ back, groupPicker }: { back?: boolean; groupPicker?: boolean }) {
  return (
    <SkeletonPage>
      {back ? <BackSkel /> : null}
      <h1 className={cn("mb-1 text-2xl font-semibold", back && "mt-2")}>Analytics</h1>
      <Skeleton className="mb-5 mt-1 h-4 w-3/4" />
      <FiltersSkel fields={4} extraWide={groupPicker} />
      <StatsSkel />
      <SectionTitleSkel />
      <div className="grid gap-6 md:grid-cols-2 md:items-center">
        <Skeleton className="mx-auto h-48 w-48 rounded-full" />
        <ListSkel rows={4} rowClassName="py-2.5" />
      </div>
      <SectionTitleSkel />
      <ChartSkel />
    </SkeletonPage>
  );
}

export function ProfileSkeleton() {
  return (
    <SkeletonPage className="max-w-md">
      <div className="mb-6 flex items-center gap-3">
        <Skeleton className="h-12 w-12 rounded-full" />
        <div className="space-y-2"><Skeleton className="h-6 w-40" /><Skeleton className="h-4 w-52" /></div>
      </div>
      <div className="space-y-5">
        <FieldSkel /><FieldSkel />
        <div className="space-y-5 border-t border-border pt-5"><Skeleton className="h-4 w-full" /><FieldSkel /><FieldSkel /></div>
        <ButtonSkel />
      </div>
    </SkeletonPage>
  );
}

export function OnboardingSkeleton() {
  return (
    <SkeletonPage className="mx-auto max-w-sm px-5 py-10">
      <h1 className="text-2xl font-semibold">Welcome. Set up your profile.</h1>
      <div className="mb-8 mt-2"><Skeleton className="h-5 w-64 max-w-full" /></div>
      <div className="space-y-5">
        <FieldSkel /><FieldSkel />
        <div className="space-y-5 border-t border-border pt-5"><Skeleton className="h-4 w-full" /><FieldSkel /><FieldSkel /></div>
        <ButtonSkel />
      </div>
    </SkeletonPage>
  );
}
