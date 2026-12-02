import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { canonicalRedirect } from "@/lib/canonical-host";

export async function proxy(request: NextRequest) {
  const to = canonicalRedirect(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "",
    process.env.PF_CANONICAL_HOST,
    request.nextUrl.pathname + request.nextUrl.search,
    process.env.PF_IS_PRODUCTION_BUILD === "1",
  );
  if (to) return NextResponse.redirect(to, 308);
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
