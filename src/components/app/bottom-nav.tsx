"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus, User, Users } from "lucide-react";
import { cn } from "@/lib/cn";

const items = [
  { href: "/", label: "Groups", icon: Users, match: (p: string) => p === "/" || (p.startsWith("/groups") && p !== "/groups/new") },
  { href: "/groups/new", label: "New group", icon: Plus, match: (p: string) => p === "/groups/new" },
  { href: "/profile", label: "Profile", icon: User, match: (p: string) => p.startsWith("/profile") },
];

export function BottomNav() {
  const pathname = usePathname();
  return (
    <>
      {/* mobile: bottom bar */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface md:hidden">
        <ul className="mx-auto flex max-w-lg">
          {items.map(({ href, label, icon: Icon, match }) => (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={match(pathname) ? "page" : undefined}
                className={cn("flex h-14 flex-col items-center justify-center gap-0.5 text-xs", match(pathname) ? "font-semibold text-text" : "text-muted")}
              >
                <Icon size={20} aria-hidden /> {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {/* desktop: top links */}
      <nav aria-label="Main" className="hidden items-center gap-6 md:flex">
        {items.map(({ href, label, match }) => (
          <Link
            key={href}
            href={href}
            aria-current={match(pathname) ? "page" : undefined}
            className={cn("text-sm", match(pathname) ? "font-semibold text-text" : "text-muted hover:text-text")}
          >
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}
