import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// group_members has two foreign keys to profiles (user_id, added_by). PostgREST rejects an un-hinted
// `profiles(...)` embed from it with PGRST201 ("more than one relationship"), which crashed the group page
// in production. The mock backend ignores `select`, so guard the source instead.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
  });
}

describe("PostgREST embeds", () => {
  it("every profiles embed from group_members names its foreign key", () => {
    const bad: string[] = [];
    for (const f of files("src")) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/from\("group_members"\)\s*\.select\("([^"]*)"\)/g)) {
        if (/(^|[\s,])profiles\(/.test(m[1])) bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("the hinted constraint name exists in the schema", () => {
    const sql = readdirSync("supabase/migrations").map((f) => readFileSync(join("supabase/migrations", f), "utf8")).join("\n");
    // Postgres auto-names an inline `user_id ... references public.profiles` FK as group_members_user_id_fkey.
    expect(sql).toMatch(/create table public\.group_members[\s\S]*?user_id\s+uuid not null references public\.profiles/);
    expect(sql).not.toMatch(/constraint\s+\w+\s+foreign key\s*\(user_id\)[\s\S]{0,80}group_members/i);
  });
});
