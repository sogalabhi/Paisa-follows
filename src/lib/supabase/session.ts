import type { SupabaseClient } from "@supabase/supabase-js";

export interface SessionUser { id: string; email: string | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The signed-in user as far as verified JWT claims can tell. Pure so it can be tested: anything that is not a
 * regular signed-in user (wrong role, anonymous, missing or malformed subject) is null.
 */
export function userFromClaims(claims: unknown): SessionUser | null {
  if (!claims || typeof claims !== "object") return null;
  const c = claims as Record<string, unknown>;
  if (typeof c.sub !== "string" || !UUID.test(c.sub)) return null;
  if (c.role !== "authenticated") return null;
  if (c.is_anonymous === true) return null;
  return { id: c.sub.toLowerCase(), email: typeof c.email === "string" ? c.email : null };
}

/**
 * Who is calling, verified without a network round trip when the Supabase project uses asymmetric JWT signing
 * keys (the signature and expiry are checked locally against the cached JWKS; an about-to-expire token is
 * refreshed first). On a project with the legacy shared secret, supabase-js falls back to asking the Auth
 * server, which is the old behaviour, so this is never less safe than getSession().
 * Use `supabase.auth.getUser()` only where fresh account data is needed.
 */
export async function getSessionUser(supabase: SupabaseClient): Promise<SessionUser | null> {
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data) return null;
  return userFromClaims(data.claims);
}
