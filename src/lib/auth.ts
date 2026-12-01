import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export interface Profile {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

/** Verified user (getUser hits the Auth server). Redirects to /login when signed out. */
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  return { supabase, user: data.user };
});

/** Signed in AND onboarded (username + name set). Otherwise redirects. */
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
