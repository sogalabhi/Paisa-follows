import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { TestDb } from "./harness";

let t: TestDb;
let asha: string, bala: string;

beforeAll(async () => {
  t = await TestDb.create();
  asha = await t.createUser("asha@x.com", "Asha Rao", "asha");
  bala = await t.createUser("bala@x.com", "Bala Kumar", "bala_k");
});

const save = (uid: string, name: string, username: string, upi: string | null = null, phone: string | null = null) =>
  t.as(uid, "select public.save_my_profile($1::text,$2::text,$3::text,$4::text)", [name, username, upi, phone]);

/** A user whose auth row predates the profile trigger: no public.profiles row. */
async function userWithoutProfile(email: string, meta: object = {}) {
  const [{ id }] = await t.admin<{ id: string }>(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id", [email, JSON.stringify(meta)]);
  await t.admin("delete from public.profiles where id = $1", [id]);
  return id;
}

describe("save_my_profile", () => {
  it("a user with no profile row can onboard (row is created, details saved)", async () => {
    const id = await userWithoutProfile("legacy@x.com", { picture: "https://img/x.png" });
    expect(await t.admin("select 1 from public.profiles where id=$1", [id])).toHaveLength(0);
    await save(id, "  Legacy User ", "Legacy_U", "legacy@okaxis", "+919876543210");
    const [p] = await t.as(id, "select full_name, username, avatar_url from public.profiles where id=$1", [id]);
    expect(p).toEqual({ full_name: "Legacy User", username: "legacy_u", avatar_url: "https://img/x.png" });
    const [d] = await t.as(id, "select upi_id, phone from public.profile_payment_details where user_id=$1", [id]);
    expect(d).toEqual({ upi_id: "legacy@okaxis", phone: "+919876543210" });
    // and can then create a group
    await t.as(id, "select public.create_group('First'::text)");
  });

  it("updates an existing profile; empty UPI and phone remove the payment details", async () => {
    await save(bala, "Bala K", "bala_k", "bala@ybl", null);
    expect(await t.as(bala, "select 1 from public.profile_payment_details where user_id=$1", [bala])).toHaveLength(1);
    await save(bala, "Bala Kumar", "bala_k", "", "  ");
    expect(await t.as(bala, "select 1 from public.profile_payment_details where user_id=$1", [bala])).toHaveLength(0);
    expect((await t.as(bala, "select full_name from public.profiles where id=$1", [bala]))[0]).toEqual({ full_name: "Bala Kumar" });
  });

  it("a username clash gives PF_USERNAME_TAKEN and changes nothing", async () => {
    const before = await t.admin("select full_name, username from public.profiles where id=$1", [bala]);
    expect(await t.asErr(bala, "select public.save_my_profile('Bala'::text,'asha'::text)")).toMatch(/PF_USERNAME_TAKEN/);
    expect(await t.asErr(bala, "select public.save_my_profile('Bala'::text,'ASHA'::text)")).toMatch(/PF_USERNAME_TAKEN/);
    expect(await t.admin("select full_name, username from public.profiles where id=$1", [bala])).toEqual(before);
    // keeping your own username is fine
    await save(bala, "Bala Kumar", "bala_k");
  });

  it("is atomic: bad payment details roll the profile change back", async () => {
    const before = await t.admin("select full_name from public.profiles where id=$1", [asha]);
    expect(await t.asErr(asha, "select public.save_my_profile('Changed'::text,'asha'::text,'not-a-upi'::text)")).toMatch(/check/i);
    expect(await t.admin("select full_name from public.profiles where id=$1", [asha])).toEqual(before);
  });

  it("validates name and username", async () => {
    expect(await t.asErr(asha, "select public.save_my_profile(''::text,'asha'::text)")).toMatch(/PF_PROFILE_INVALID/);
    expect(await t.asErr(asha, "select public.save_my_profile($1::text,'asha'::text)", ["x".repeat(81)])).toMatch(/PF_PROFILE_INVALID/);
    for (const bad of ["ab", "has space", "bad-dash", "x".repeat(21), ""]) {
      expect(await t.asErr(asha, "select public.save_my_profile('A'::text,$1::text)", [bad])).toMatch(/PF_USERNAME_INVALID/);
    }
    expect(await t.asErr(asha, "select public.save_my_profile(null::text,null::text)")).toMatch(/PF_/);
  });

  it("only ever writes the caller's own row", async () => {
    const other = await t.admin("select full_name, username from public.profiles where id=$1", [bala]);
    await save(asha, "Asha R", "asha");
    expect(await t.admin("select full_name, username from public.profiles where id=$1", [bala])).toEqual(other);
    // there is no id parameter at all
    expect(await t.asErr(asha, "select public.save_my_profile(p_full_name => 'x', p_username => 'xyz', p_id => $1)", [bala])).not.toBe("");
    // direct writes to another user's rows stay blocked
    await t.as(asha, "update public.profiles set full_name='Hacked' where id=$1", [bala]);
    expect((await t.admin<{ full_name: string }>("select full_name from public.profiles where id=$1", [bala]))[0].full_name).toBe("Bala Kumar");
    expect(await t.asErr(asha, "insert into public.profiles(id, username) values ($1, 'forged')", [bala])).toMatch(/permission|row-level/i);
  });

  it("is not callable without signing in or as anon", async () => {
    expect(await t.asErr("00000000-0000-0000-0000-000000000000", "select public.save_my_profile('A'::text,'abc'::text)")).toMatch(/foreign key|violates|PF_/i);
    await expect(t.anon("select public.save_my_profile('A'::text,'abc'::text)")).rejects.toThrow(/permission denied/i);
  });
});

describe("backfill", () => {
  it("creates profiles (name and https avatar from metadata) only for users without one", async () => {
    const a = await userWithoutProfile("b1@x.com", { full_name: "Back Fill", avatar_url: "https://ok/a.png" });
    const b = await userWithoutProfile("b2@x.com", { name: "Insecure", picture: "http://bad/a.png" });
    const c = await userWithoutProfile("b3@x.com");
    const sqlFile = fs.readFileSync(path.resolve(import.meta.dirname, "../../supabase/migrations/20261201000600_save_my_profile.sql"), "utf8");
    const backfill = sqlFile.split("-- BACKFILL START")[1].split("-- BACKFILL END")[0];
    await t.admin(backfill);
    const rows = await t.admin<{ id: string; full_name: string | null; avatar_url: string | null; username: string | null }>(
      "select id, full_name, avatar_url, username from public.profiles where id = any($1::uuid[])", [[a, b, c]]);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by[a]).toMatchObject({ full_name: "Back Fill", avatar_url: "https://ok/a.png", username: null });
    expect(by[b]).toMatchObject({ full_name: "Insecure", avatar_url: null });
    expect(by[c]).toMatchObject({ full_name: null });
    // existing profiles are untouched and running it again changes nothing
    expect((await t.admin("select full_name from public.profiles where id=$1", [asha]))[0]).toEqual({ full_name: "Asha R" });
    await t.admin(backfill);
    expect(await t.admin("select 1 from public.profiles where id = any($1::uuid[])", [[a, b, c]])).toHaveLength(3);
  });
});
