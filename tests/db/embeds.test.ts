import { beforeAll, describe, expect, it } from "vitest";
import { TestDb } from "./harness";

let t: TestDb;
beforeAll(async () => { t = await TestDb.create(); });

describe("group_members -> profiles foreign keys", () => {
  it("has two FKs to profiles (so un-hinted embeds are ambiguous) and the hint name used by the app exists", async () => {
    const rows = await t.admin<{ conname: string }>(
      `select conname from pg_constraint
        where conrelid = 'public.group_members'::regclass and confrelid = 'public.profiles'::regclass and contype = 'f'
        order by conname`);
    const names = rows.map((r) => r.conname);
    expect(names.length).toBe(2);
    expect(names).toContain("group_members_user_id_fkey");
  });
});
