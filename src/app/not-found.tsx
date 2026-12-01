import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Not found" };

/** Also shown for groups or expenses the viewer cannot read, so existence is never revealed. */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <p className="text-sm text-muted">404</p>
      <h1 className="mt-2 text-3xl font-semibold">We can&apos;t find that page.</h1>
      <p className="mt-3 text-muted">
        The link may be old, or the group or expense may have been removed, or it isn&apos;t one you have access to.
      </p>
      <div className="mt-6">
        <Link href="/" className={cn(buttonVariants())}>Back to Groups</Link>
      </div>
    </main>
  );
}
