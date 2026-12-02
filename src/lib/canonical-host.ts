/**
 * Vercel gives a production deployment several *.vercel.app names, e.g. the short project alias
 * `paisa-follows.vercel.app` and the team alias `paisa-follows-sogalabhis-projects.vercel.app`. Supabase falls back to
 * whatever its Site URL is, so sign-ins could land on the team alias. That one is behind Vercel's deployment
 * protection, and its cookies are separate from the real site's.
 *
 * Returns the URL to redirect to when `requestHost` is a longer *.vercel.app alias of the same project, else null.
 * It only ever moves from a longer alias to the shorter canonical one (never the reverse), so a wrong
 * NEXT_PUBLIC_SITE_URL can't send the real domain elsewhere. Custom domains, localhost, other projects and preview
 * builds are left alone.
 */
export function canonicalRedirect(
  requestHost: string, canonicalHost: string | undefined, pathAndQuery: string, isProductionBuild: boolean,
): string | null {
  // Only the production build: preview builds are reached through their own longer aliases on purpose.
  if (!isProductionBuild) return null;
  const req = requestHost.toLowerCase().split(":")[0];
  const can = (canonicalHost ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!can || req === can) return null;
  const sfx = ".vercel.app";
  if (!req.endsWith(sfx) || !can.endsWith(sfx)) return null;
  const project = can.slice(0, -sfx.length);
  if (!project || project.includes(".")) return null;
  const reqLabel = req.slice(0, -sfx.length);
  if (reqLabel.includes(".") || !reqLabel.startsWith(`${project}-`)) return null;
  return `https://${can}${pathAndQuery.startsWith("/") ? pathAndQuery : `/${pathAndQuery}`}`;
}
