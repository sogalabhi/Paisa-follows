import Link from "next/link";
import { requireOnboarded } from "@/lib/auth";
import { BottomNav } from "@/components/app/bottom-nav";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireOnboarded();
  return (
    <div className="min-h-dvh pb-20 md:pb-0">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link href="/" className="font-semibold">Paisa Follows</Link>
          <BottomNav />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-5">{children}</main>
    </div>
  );
}
