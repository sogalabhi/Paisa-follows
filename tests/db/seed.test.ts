import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { TestDb } from "./harness";

const SEED = path.resolve(import.meta.dirname, "../../supabase/seed");
let t: TestDb;
let me: string;

beforeAll(async () => {
  t = await TestDb.create();
  // The real auth.users has more columns than the stub; add the ones the seed writes.
  await t.admin(`alter table auth.users
    add column instance_id uuid, add column aud text, add column role text, add column raw_app_meta_data jsonb,
    add column email_confirmed_at timestamptz, add column created_at timestamptz, add column updated_at timestamptz,
    add column confirmation_token text, add column recovery_token text, add column email_change_token_new text,
    add column email_change text`);
  me = await t.createUser("me@x.com", "Abhijith Sogal", "sogalabhi");
});

const net = async (gid: string) =>
  Object.fromEntries(
    (await t.as<{ user_id: string; net_paise: string }>(me, "select user_id, net_paise from public.group_balances($1)", [gid]))
      .map((r) => [r.user_id, Number(r.net_paise)]),
  );

describe("demo seed", () => {
  it("loads, commits (deferred split checks pass) and gives the documented balances", async () => {
    await t.admin(fs.readFileSync(path.join(SEED, "demo.sql"), "utf8"));
    const trip = await net("d0000000-0000-4000-8000-0000000000a1");
    expect(trip[me]).toBe(702000);
    expect(trip["d0000000-0000-4000-8000-000000000002"]).toBe(122000);
    expect(trip["d0000000-0000-4000-8000-000000000001"]).toBe(-320000);
    expect(trip["d0000000-0000-4000-8000-000000000003"]).toBe(-504000);
    expect(Object.values(trip).reduce((a, b) => a + b, 0)).toBe(0);
    const flat = await net("d0000000-0000-4000-8000-0000000000a2");
    expect(flat[me]).toBe(-120000);
  });

  it("refuses to run twice", async () => {
    await expect(t.admin(fs.readFileSync(path.join(SEED, "demo.sql"), "utf8"))).rejects.toThrow(/already exists/);
  });

  it("cleanup removes all demo rows and keeps the real user", async () => {
    await t.admin(fs.readFileSync(path.join(SEED, "demo-cleanup.sql"), "utf8"));
    const [{ n }] = await t.admin<{ n: string }>(
      "select (select count(*) from public.groups) + (select count(*) from public.expenses) + (select count(*) from auth.users where email like '%.demo@example.com') as n");
    expect(Number(n)).toBe(0);
    const [{ c }] = await t.admin<{ c: string }>("select count(*) as c from public.profiles where id = $1", [me]);
    expect(Number(c)).toBe(1);
  });
});
