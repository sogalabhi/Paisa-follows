"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";

/** Route-level error boundary. Never shows the error message (it can contain internals); only the digest. */
export default function GlobalRouteError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("[route-error]", { digest: error.digest ?? null, name: error.name });
  }, [error]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <p className="text-sm text-muted">Error</p>
      <h1 className="mt-2 text-3xl font-semibold">Something went wrong.</h1>
      <p className="mt-3 text-muted">
        That didn&apos;t work, and nothing has been lost. Try again, or go back to your groups.
      </p>
      {error.digest ? <p className="money mt-3 text-xs text-muted">Reference: {error.digest}</p> : null}
      <div className="mt-6 flex gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href="/" className={cn(buttonVariants({ variant: "secondary" }))}>Back to Groups</Link>
      </div>
    </main>
  );
}
