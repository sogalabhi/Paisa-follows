import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { proxyDecision } from "@/lib/proxy-decision";
import { getSessionUser } from "@/lib/supabase/session";
import { codeRedirectTarget } from "@/lib/auth-code-redirect";

/** Refresh the session cookie and redirect unauthenticated users away from app routes. */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  // A sign-in code that landed on the wrong page (Supabase fell back to the Site URL): finish it at the callback.
  const toCallback = codeRedirectTarget(request.method, request.nextUrl.pathname, request.nextUrl.search);
  if (toCallback) return NextResponse.redirect(new URL(toCallback, request.url));

  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });

  // Verified from the JWT (locally, with asymmetric signing keys); also refreshes a token that is about to expire.
  const user = await getSessionUser(supabase);
  const { pathname, search } = request.nextUrl;
  const decision = proxyDecision({ pathname, search, signedIn: !!user });
  if (decision.kind === "next") return response;

  const url = request.nextUrl.clone();
  url.pathname = decision.to;
  url.search = decision.query ? `?${new URLSearchParams(decision.query).toString()}` : "";
  const res = NextResponse.redirect(url);
  for (const c of response.cookies.getAll()) res.cookies.set(c);
  return res;
}
