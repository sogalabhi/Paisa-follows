import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { TestDb } from "./harness";

// The hand-run production check must itself be correct: on a healthy database it reports INVITES OK and leaves
// nothing behind.
const SCRIPT = fs.readFileSync(path.resolve(import.meta.dirname, "../../supabase/seed/check-invites.sql"), "utf8");

describe("supabase/seed/check-invites.sql", () => {
  it("reports OK on a healthy database and rolls everything back", async () => {
    const t = await TestDb.create();
    const a = await t.createUser("a@x.com", "A", "aaa");
    await t.createUser("b@x.com", "B", "bbb");
    const [{ g }] = await t.as<{ g: string }>(a, "select public.create_group('G', null, 'trip') as g");
    const before = await t.admin("select (select count(*) from public.group_invites) i, (select count(*) from public.group_members) m");
    const err = await t.admin(SCRIPT).then(() => "no error").catch((e) => String(e));
    expect(err).toMatch(/INVITES OK/);
    expect(err).not.toMatch(/skipped/);
    const after = await t.admin("select (select count(*) from public.group_invites) i, (select count(*) from public.group_members) m");
    expect(after).toEqual(before);
    expect(g).toBeTruthy();
  });
});
