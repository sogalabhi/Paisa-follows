import { cn } from "@/lib/cn";

/** A placeholder block. Decorative: screen readers get the page-level "Loading…" instead. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("pf-skeleton rounded-sm", className)} />;
}

/** Wrapper for a whole loading screen: marks the region busy and announces it once. */
export function SkeletonPage({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div aria-busy="true" role="status" className={className}>
      <span className="sr-only">Loading…</span>
      {children}
    </div>
  );
}
