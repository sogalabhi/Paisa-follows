import { cn } from "@/lib/cn";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = (parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts).map((p) => Array.from(p)[0] ?? "");
  return letters.join("").toUpperCase() || "?";
}

export function Avatar({ name, url, className }: { name: string; url?: string | null; className?: string }) {
  const base = "inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-surface-alt text-xs font-semibold";
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" referrerPolicy="no-referrer" className={cn(base, "object-cover", className)} />;
  }
  return <span aria-hidden className={cn(base, className)}>{initials(name)}</span>;
}
