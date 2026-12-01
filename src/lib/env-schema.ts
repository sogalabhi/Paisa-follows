import { z } from "zod";
import { resolveSiteUrl } from "./site-url";

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url({ message: "must be a full URL, e.g. https://xxxx.supabase.co" }),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20, { message: "looks too short to be a Supabase anon key" }),
  NEXT_PUBLIC_SITE_URL: z
    .url({ message: "must be a full URL, e.g. http://localhost:3000" })
    .transform((v) => v.replace(/\/+$/, "")),
});

export type Env = z.infer<typeof schema>;

/** Validate a raw env object. Never echoes values (they may be secrets), only variable names. */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  const withSite = { ...raw, NEXT_PUBLIC_SITE_URL: resolveSiteUrl(raw) };
  const result = schema.safeParse(withSite);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => {
    const key = String(i.path[0] ?? "?");
    const missing = withSite[key as keyof typeof withSite] === undefined || withSite[key as keyof typeof withSite] === "";
    return `  - ${key}: ${missing ? "is missing" : i.message}`;
  });
  throw new Error(
    `Invalid environment configuration:\n${lines.join("\n")}\n` +
      "Set NEXT_PUBLIC_SITE_URL (on Vercel it falls back to the deployment URL automatically). Copy .env.example to .env.local and fill in the values (see docs/SETUP.md).",
  );
}
