"use client";
/**
 * Pending feedback for navigations that stay on the same route (filters, pagers). `loading.tsx` only covers
 * moving to another segment. Wrap a page's filter form and results in <PendingNav>: a submit or pager click
 * shows a thin progress bar and dims the results (<PendingResults>) until the new page arrives.
 */
import * as React from "react";
import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/cn";

interface Ctx { pending: boolean; setLinkPending: (v: boolean) => void; submit: (url: string) => void }
const PendingCtx = React.createContext<Ctx>({ pending: false, setLinkPending: () => undefined, submit: () => undefined });

export function PendingNav({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [transitioning, start] = React.useTransition();
  const [linkPending, setLinkPending] = React.useState(false);
  const pending = transitioning || linkPending;
  const submit = React.useCallback((url: string) => start(() => router.push(url)), [router]);
  const value = React.useMemo(() => ({ pending, setLinkPending, submit }), [pending, submit]);
  return (
    <PendingCtx.Provider value={value}>
      <div
        aria-hidden
        className={cn("pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden transition-opacity duration-150", pending ? "opacity-100" : "opacity-0")}
      >
        <div className="pf-progress h-full w-full bg-text" />
      </div>
      {children}
    </PendingCtx.Provider>
  );
}

/** Dims its children while a filter or pager navigation is in flight. */
export function PendingResults({ children, className }: { children: React.ReactNode; className?: string }) {
  const { pending } = React.useContext(PendingCtx);
  return (
    <div aria-busy={pending || undefined} className={cn("transition-opacity duration-150", pending && "opacity-60", className)}>
      {children}
    </div>
  );
}

/** A GET form that navigates with a transition. Empty fields are left out of the URL, like a browser would not, but cleaner. */
export function FilterForm({ action, className, children }: { action: string; className?: string; children: React.ReactNode }) {
  const { submit } = React.useContext(PendingCtx);
  function onSubmit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(ev.currentTarget).entries()) {
      if (typeof v === "string" && v !== "") params.append(k, v);
    }
    const qs = params.toString();
    submit(qs ? `${action}?${qs}` : action);
  }
  return <form method="get" action={action} onSubmit={onSubmit} className={className}>{children}</form>;
}

/** Submit button for a FilterForm: disabled with a spinner while the navigation is pending. */
export function FilterSubmit({ children, loadingLabel, className, ...props }: Omit<ButtonProps, "loading" | "type"> & { loadingLabel: string }) {
  const { pending } = React.useContext(PendingCtx);
  return <Button type="submit" loading={pending} loadingLabel={loadingLabel} className={cn("min-w-28", className)} {...props}>{children}</Button>;
}

function LinkReporter() {
  const { pending } = useLinkStatus();
  const { setLinkPending } = React.useContext(PendingCtx);
  React.useEffect(() => {
    setLinkPending(pending);
    return () => setLinkPending(false);
  }, [pending, setLinkPending]);
  return null;
}

/** A Link that reports its pending state to the surrounding <PendingNav>. */
export function PagerLink({ children, ...props }: React.ComponentProps<typeof Link>) {
  return <Link {...props}>{children}<LinkReporter /></Link>;
}
