import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { isPublicPath } from "@/lib/public-paths";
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

  // getUser() validates the token with the Auth server (getSession() would trust the cookie).
  const { data } = await supabase.auth.getUser();
  const { pathname, search } = request.nextUrl;

  const redirect = (to: string, query?: Record<string, string>) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = query ? `?${new URLSearchParams(query).toString()}` : "";
    const res = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) res.cookies.set(c);
    return res;
  };

  if (!data.user && !isPublicPath(pathname)) {
    return redirect("/login", pathname === "/" ? undefined : { next: `${pathname}${search}` });
  }
  if (data.user && pathname === "/login") return redirect("/");
  return response;
}
