import { isPublicPath } from "@/lib/public-paths";

export type ProxyDecision =
  | { kind: "next" }
  | { kind: "redirect"; to: string; query?: Record<string, string> };

/** What the proxy does for a request, given only the path and whether the session verified. */
export function proxyDecision(input: { pathname: string; search: string; signedIn: boolean }): ProxyDecision {
  const { pathname, search, signedIn } = input;
  if (!signedIn && !isPublicPath(pathname)) {
    return { kind: "redirect", to: "/login", query: pathname === "/" ? undefined : { next: `${pathname}${search}` } };
  }
  if (signedIn && pathname === "/login") return { kind: "redirect", to: "/" };
  return { kind: "next" };
}
