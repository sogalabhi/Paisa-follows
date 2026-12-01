import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";

export interface Profile {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

/**
 * Verified user from the JWT claims (no network round trip with asymmetric signing keys). Redirects to /login when
 * signed out. Cached per request, so the layout and the page share one check.
 */
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) redirect("/login");
  return { supabase, user };
});

/**
 * Signed in AND onboarded (username + name set). Otherwise redirects. The (app) layout calls this; pages that do
 * not need the profile call requireUser() instead so their queries run in parallel with the layout's profile read.
 */
export const requireOnboarded = cache(async () => {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, username, avatar_url")
    .eq("id", user.id)
    .maybeSingle<Profile>();
  if (!profile || !profile.username || !profile.full_name) redirect("/onboarding");
  return { supabase, user, profile };
});
