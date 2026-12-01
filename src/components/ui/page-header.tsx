import Link from "next/link";
import { ChevronLeft } from "lucide-react";

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 py-2 text-sm text-muted hover:text-text">
      <ChevronLeft size={16} aria-hidden /> {label}
    </Link>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 mt-8 text-sm font-semibold uppercase tracking-wide text-muted">{children}</h2>;
}
