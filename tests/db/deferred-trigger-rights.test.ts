import { beforeAll, describe, expect, it } from "vitest";
import { TestDb } from "./harness";

// In production, Supabase's function owner is not a superuser, and the deferred split-consistency trigger fires at
// COMMIT as `authenticated`. It failed with "permission denied for schema private". PGlite runs as a superuser, so
// a plain RPC call can't reproduce it; these tests pin the properties that make it safe instead.
let t: TestDb;
beforeAll(async () => { t = await TestDb.create(); });

describe("deferred trigger privileges", () => {
  it("every trigger function that can fire outside a security-definer RPC runs with its owner's rights", async () => {
    const rows = await t.admin<{ fn: string; secdef: boolean }>(`
      select distinct p.oid::regprocedure::text as fn, p.prosecdef as secdef
        from pg_trigger tg join pg_proc p on p.oid = tg.tgfoid
        join pg_class c on c.oid = tg.tgrelid join pg_namespace n on n.oid = c.relnamespace
       where not tg.tgisinternal and n.nspname = 'public' and tg.tgdeferrable`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r, r.fn).toMatchObject({ secdef: true });
  });

  it("authenticated can look up names in private but cannot execute anything there", async () => {
    const [{ usage }] = await t.admin<{ usage: boolean }>("select has_schema_privilege('authenticated','private','usage') as usage");
    expect(usage).toBe(true);
    const exec = await t.admin<{ fn: string }>(`
      select p.oid::regprocedure::text as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private'
         and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`);
    expect(exec).toEqual([]);
  });

  it("anon still has no usage on private", async () => {
    const [{ usage }] = await t.admin<{ usage: boolean }>("select has_schema_privilege('anon','private','usage') as usage");
    expect(usage).toBe(false);
  });
});
