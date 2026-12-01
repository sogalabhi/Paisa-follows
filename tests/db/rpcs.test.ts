import { beforeAll, describe, expect, it } from "vitest";
import { TestDb, toGroupJson } from "./harness";
import {
  computeBalances, computeSplit, simplifyDebts, splitEqual, sumNets,
  type BalanceExpense, type SplitLine, type SplitRequest,
} from "@/lib/money";
import { rng } from "../helpers";

let t: TestDb;
let asha: string, bala: string, chitra: string, dev: string, ghost: string;
const methodOf = (r: SplitRequest) => r.method;

beforeAll(async () => {
  t = await TestDb.create();
  asha = await t.createUser("asha@x.com", "Asha Rao", "asha");
  bala = await t.createUser("bala@x.com", "Bala Kumar", "bala_k");
  chitra = await t.createUser("chitra@x.com", "Chitra Iyer", "chitra");
  dev = await t.createUser("dev@x.com", "Dev Patel", "dev");
  ghost = await t.createUser("ghost@x.com", null, null); // never onboarded
});

async function newGroup(admin: string, members: string[] = [], name = "Goa") {
  const [{ id }] = await t.as<{ id: string }>(admin, "select public.create_group($1::text) as id", [name]);
  for (const m of members) await t.as(admin, "select public.add_group_member($1, $2)", [id, m]);
  return id;
}

async function addExpense(
  uid: string, gid: string,
  o: { amount: number; paidBy: string; req: SplitRequest; desc?: string; category?: string; date?: string },
) {
  const out = computeSplit(o.req);
  if (!out.ok) throw new Error(`split setup failed: ${out.code}`);
  const [{ id }] = await t.as<{ id: string }>(
    uid,
    `select public.create_expense($1::uuid,$2::text,$3::bigint,$4::uuid,$5::text,$6::date,$7::text,$8::text,$9::jsonb) as id`,
    [gid, o.desc ?? "Dinner", o.amount, o.paidBy, o.category ?? "food", o.date ?? "2026-11-30", null, methodOf(o.req), toGroupJson(out.splits)],
  );
  return id;
}

const rawCreate = (uid: string, gid: string, amount: number, paidBy: string, method: string, splits: SplitLine[]) =>
  t.asErr(uid,
    `select public.create_expense($1::uuid,'x'::text,$2::bigint,$3::uuid,'food'::text,'2026-11-30'::date,null::text,$4::text,$5::jsonb)`,
    [gid, amount, paidBy, method, toGroupJson(splits)]);

const balances = (uid: string, gid: string) =>
  t.as<{ user_id: string; role: string; status: string; paid_paise: string; owed_paise: string; sent_paise: string; received_paise: string; net_paise: string }>(
    uid, "select * from public.group_balances($1)", [gid]);
const netOf = async (uid: string, gid: string, who: string) =>
  Number((await balances(uid, gid)).find((r) => r.user_id === who)!.net_paise);

describe("profiles", () => {
  it("trigger creates a profile from OAuth metadata; https avatar only", async () => {
    const id = await t.createUser("g@x.com", "G User", null, { avatar_url: "http://insecure/x.png" });
    expect((await t.as(id, "select full_name, username, avatar_url from public.profiles where id=$1", [id]))[0])
      .toEqual({ full_name: "G User", username: null, avatar_url: null });
    const id2 = await t.createUser("g2@x.com", null, null, { picture: "https://ok/x.png", name: "Pic Name" });
    expect((await t.as(id2, "select full_name, avatar_url from public.profiles where id=$1", [id2]))[0])
      .toEqual({ full_name: "Pic Name", avatar_url: "https://ok/x.png" });
  });
  it("username format and uniqueness enforced", async () => {
    for (const bad of ["ab", "Has_Upper", "has-dash", "x".repeat(21), "a b"]) {
      expect(await t.asErr(dev, "update public.profiles set username=$1 where id=$2", [bad, dev])).not.toBe("");
    }
    expect(await t.asErr(dev, "update public.profiles set username='asha' where id=$1", [dev])).toMatch(/unique|duplicate/i);
  });
  it("users can only update their own profile and only allowed columns", async () => {
    await t.as(asha, "update public.profiles set full_name='Hacked' where id=$1", [bala]);
    expect((await t.admin<{ full_name: string }>("select full_name from public.profiles where id=$1", [bala]))[0].full_name).toBe("Bala Kumar");
    expect(await t.asErr(asha, "update public.profiles set id=$1 where id=$2", [bala, asha])).toMatch(/permission/i);
    expect(await t.asErr(asha, "insert into public.profiles(id) values (gen_random_uuid())")).toMatch(/permission/i);
  });
  it("strangers cannot see each other's profile; group mates can", async () => {
    expect(await t.as(dev, "select id from public.profiles where id=$1", [asha])).toHaveLength(0);
    const g = await newGroup(asha, [bala], "Pair");
    expect(await t.as(bala, "select id from public.profiles where id=$1", [asha])).toHaveLength(1);
    expect(g).toBeTruthy();
  });
});

describe("payment details (phone / UPI)", () => {
  it("validates formats", async () => {
    expect(await t.asErr(asha, "insert into public.profile_payment_details(user_id, upi_id) values ($1,'bad')", [asha])).toMatch(/check/i);
    expect(await t.asErr(asha, "insert into public.profile_payment_details(user_id, phone) values ($1,'12345')", [asha])).toMatch(/check/i);
    await t.as(asha, "insert into public.profile_payment_details(user_id, upi_id, phone) values ($1,'asha@okhdfc','+919876543210')", [asha]);
  });
  it("self always; stranger never; active co-members yes; former member no", async () => {
    await t.as(bala, "insert into public.profile_payment_details(user_id, upi_id) values ($1,'bala@ybl')", [bala]);
    expect(await t.as(asha, "select upi_id from public.profile_payment_details where user_id=$1", [asha])).toHaveLength(1);
    expect(await t.as(dev, "select * from public.profile_payment_details")).toHaveLength(0);
    const g = await newGroup(asha, [bala], "Share");
    expect(await t.as(bala, "select upi_id from public.profile_payment_details where user_id=$1", [asha])).toHaveLength(1);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, bala]);
    // asha and bala still share the earlier "Pair" group, so still visible; dev has none
    expect(await t.as(dev, "select * from public.profile_payment_details where user_id in ($1,$2)", [asha, bala])).toHaveLength(0);
  });
  it("cannot write someone else's details", async () => {
    expect(await t.asErr(dev, "insert into public.profile_payment_details(user_id, upi_id) values ($1,'x1@ybl')", [asha])).toMatch(/row-level security/i);
    await t.as(dev, "update public.profile_payment_details set upi_id='evil@ybl' where user_id=$1", [asha]);
    expect((await t.admin<{ upi_id: string }>("select upi_id from public.profile_payment_details where user_id=$1", [asha]))[0].upi_id).toBe("asha@okhdfc");
  });
  it("former member loses visibility once no active group is shared", async () => {
    const e = await t.createUser("e@x.com", "Esha", "esha");
    const f = await t.createUser("f@x.com", "Farhan", "farhan");
    await t.as(f, "insert into public.profile_payment_details(user_id, upi_id) values ($1,'ff@ybl')", [f]);
    const g = await newGroup(e, [f], "Tmp");
    expect(await t.as(e, "select 1 from public.profile_payment_details where user_id=$1", [f])).toHaveLength(1);
    await t.as(e, "select public.remove_group_member($1,$2)", [g, f]);
    expect(await t.as(e, "select 1 from public.profile_payment_details where user_id=$1", [f])).toHaveLength(0);
  });
});

describe("groups and RLS", () => {
  it("create_group needs an onboarded user and makes the creator admin atomically", async () => {
    expect(await t.asErr(ghost, "select public.create_group('X'::text)")).toMatch(/PF_NOT_ONBOARDED/);
    const g = await newGroup(asha, [], "Trip");
    const m = await t.as(asha, "select role, status from public.group_members where group_id=$1", [g]);
    expect(m).toEqual([{ role: "admin", status: "active" }]);
  });
  it("invalid group input is rejected by the database", async () => {
    expect(await t.asErr(asha, "select public.create_group(''::text)")).toMatch(/check/i);
    expect(await t.asErr(asha, "select public.create_group('x'::text,null::text,'weird'::text)")).toMatch(/check/i);
    expect(await t.asErr(asha, "select public.create_group('x'::text,null::text,'trip'::text,'2026-02-02'::date,'2026-01-01'::date)")).toMatch(/check/i);
    expect(await t.asErr(asha, "select public.create_group('x'::text,null::text,'trip'::text,null::date,null::date,'javascript:alert(1)'::text)")).toMatch(/check/i);
  });
  it("trip fields are stored", async () => {
    const [{ id }] = await t.as<{ id: string }>(asha, "select public.create_group('Goa 26'::text,'d'::text,'trip'::text,'2026-12-01'::date,'2026-12-05'::date,'https://photos.example/a'::text) as id");
    const [g] = await t.as(asha, "select group_type, start_date, photos_album_url, currency from public.groups where id=$1", [id]);
    expect(g).toMatchObject({ group_type: "trip", currency: "INR", photos_album_url: "https://photos.example/a" });
  });
  it("non-members, removed members and anon see nothing; direct writes are denied", async () => {
    const g = await newGroup(asha, [bala], "Private");
    const e = await addExpense(asha, g, { amount: 10000, paidBy: asha, req: { method: "equal", totalPaise: 10000, participants: [{ userId: asha }, { userId: bala }] } });
    for (const table of ["groups", "group_members", "expenses", "expense_splits", "settlements"]) {
      expect(await t.as(dev, `select * from public.${table}`)).toEqual(
        // dev is in no group at this point
        [],
      );
    }
    expect(await t.as(dev, "select * from public.expenses where id=$1", [e])).toHaveLength(0);
    expect(await t.asErr(dev, "select * from public.group_balances($1)", [g])).toMatch(/PF_FORBIDDEN/);
    expect(await t.asErr(dev, "select public.create_expense($1::uuid,'x'::text,100::bigint,$2::uuid,'food'::text,null::date,null::text,'equal'::text,'[]'::jsonb)", [g, dev])).toMatch(/PF_FORBIDDEN/);
    await expect(t.anon("select * from public.groups")).rejects.toThrow(/permission denied/i);
    await expect(t.anon("select * from public.expenses")).rejects.toThrow(/permission denied/i);
    await expect(t.anon("select public.search_users('as')")).rejects.toThrow(/permission denied/i);
    // direct writes
    expect(await t.asErr(asha, "insert into public.expenses(group_id,description,amount_paise,paid_by,category,split_method,created_by) values ($1,'x',1,$2,'food','equal',$2)", [g, asha])).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "update public.expenses set amount_paise=1 where id=$1", [e])).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "delete from public.expenses where id=$1", [e])).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "update public.group_members set role='admin' where group_id=$1", [g])).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "insert into public.settlements(group_id,paid_by,paid_to,amount_paise,created_by) values ($1,$2,$3,1,$2)", [g, bala, asha])).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "update public.groups set name='x' where id=$1", [g])).toMatch(/permission denied/i);
  });
  it("update_group is admin only", async () => {
    const g = await newGroup(asha, [bala], "Edit me");
    expect(await t.asErr(bala, "select public.update_group($1,'N'::text,null::text,'trip'::text,null::date,null::date,null::text)", [g])).toMatch(/PF_FORBIDDEN/);
    await t.as(asha, "select public.update_group($1,'Renamed'::text,'desc'::text,'trip'::text,null::date,null::date,null::text)", [g]);
    expect((await t.as<{ name: string }>(bala, "select name from public.groups where id=$1", [g]))[0].name).toBe("Renamed");
  });
});

describe("members", () => {
  it("add: admin only, onboarded only, no duplicates", async () => {
    const g = await newGroup(asha, [bala], "M1");
    expect(await t.asErr(bala, "select public.add_group_member($1,$2)", [g, chitra])).toMatch(/PF_FORBIDDEN/);
    expect(await t.asErr(asha, "select public.add_group_member($1,$2)", [g, ghost])).toMatch(/PF_USER_NOT_FOUND/);
    expect(await t.asErr(asha, "select public.add_group_member($1,$2)", [g, bala])).toMatch(/PF_ALREADY_MEMBER/);
    expect(await t.asErr(dev, "select public.add_group_member($1,$2)", [g, chitra])).toMatch(/PF_FORBIDDEN/);
  });
  it("remove: net must be exactly zero; history preserved; access revoked; re-add reactivates", async () => {
    const g = await newGroup(asha, [bala, chitra], "M2");
    await addExpense(asha, g, { amount: 30000, paidBy: asha, req: { method: "equal", totalPaise: 30000, participants: [{ userId: asha }, { userId: bala }, { userId: chitra }] } });
    expect(await t.asErr(asha, "select public.remove_group_member($1,$2)", [g, bala])).toMatch(/PF_BALANCE_NOT_ZERO/);
    expect(await t.asErr(asha, "select public.remove_group_member($1,$2)", [g, asha])).toMatch(/PF_BALANCE_NOT_ZERO|PF_LAST_ADMIN/);
    await t.as(bala, "select public.record_settlement($1,$2,$3,10000::bigint)", [g, bala, asha]);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, bala]);
    const [m] = await t.admin<{ status: string; left_at: string }>("select status, left_at from public.group_members where group_id=$1 and user_id=$2", [g, bala]);
    expect(m.status).toBe("removed");
    expect(m.left_at).not.toBeNull();
    // history preserved and counted: sum of nets still 0 including removed row
    const b = await balances(asha, g);
    expect(b.reduce((a, r) => a + Number(r.net_paise), 0)).toBe(0);
    expect(b.find((r) => r.user_id === bala)).toMatchObject({ status: "removed", net_paise: "0", owed_paise: "10000", sent_paise: "10000" });
    // removed member loses access
    expect(await t.as(bala, "select * from public.groups where id=$1", [g])).toHaveLength(0);
    expect(await t.as(bala, "select * from public.expenses where group_id=$1", [g])).toHaveLength(0);
    // but others still see their name
    expect(await t.as(chitra, "select full_name from public.profiles where id=$1", [bala])).toHaveLength(1);
    // removed members cannot be participants
    expect(await rawCreate(asha, g, 100, asha, "equal", [{ userId: bala, amountPaise: 100, inputValue: null }])).toMatch(/PF_NOT_MEMBER/);
    // reactivate
    await t.as(asha, "select public.add_group_member($1,$2)", [g, bala]);
    expect((await t.admin("select * from public.group_members where group_id=$1 and user_id=$2", [g, bala]))).toHaveLength(1);
    expect(await t.as(bala, "select * from public.groups where id=$1", [g])).toHaveLength(1);
  });
  it("last admin rules; members can leave only when settled", async () => {
    const g = await newGroup(asha, [bala], "M3");
    expect(await t.asErr(asha, "select public.remove_group_member($1,$2)", [g, asha])).toMatch(/PF_LAST_ADMIN/);
    expect(await t.asErr(asha, "select public.set_member_role($1,$2,'member'::text)", [g, asha])).toMatch(/PF_LAST_ADMIN/);
    expect(await t.asErr(bala, "select public.remove_group_member($1,$2)", [g, asha])).toMatch(/PF_FORBIDDEN/);
    await t.as(asha, "select public.set_member_role($1,$2,'admin'::text)", [g, bala]);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, asha]); // now allowed
    expect(await t.as(asha, "select * from public.groups where id=$1", [g])).toHaveLength(0);
    await t.as(bala, "select public.remove_group_member($1,$2)", [g, bala]).catch(() => undefined);
    expect(await t.asErr(bala, "select public.remove_group_member($1,$2)", [g, bala])).toMatch(/LAST_ADMIN|NOT_MEMBER/);
  });
  it("member can leave themselves", async () => {
    const g = await newGroup(asha, [bala], "M4");
    await t.as(bala, "select public.remove_group_member($1,$2)", [g, bala]);
    expect(await t.as(bala, "select * from public.groups where id=$1", [g])).toHaveLength(0);
  });
});

describe("expenses: each split type", () => {
  it("equal 100/3, percentage, shares, custom store concrete paise and inputs", async () => {
    const g = await newGroup(asha, [bala, chitra], "Splits");
    const users = [asha, bala, chitra];
    const e1 = await addExpense(asha, g, { amount: 10000, paidBy: asha, req: { method: "equal", totalPaise: 10000, participants: users.map((userId) => ({ userId })) } });
    expect((await t.as(asha, "select user_id, amount_paise from public.expense_splits where expense_id=$1 order by amount_paise desc, user_id", [e1])).map((r) => Number(r.amount_paise)).sort()).toEqual([3333, 3333, 3334]);
    const e2 = await addExpense(bala, g, { amount: 120000, paidBy: bala, req: { method: "percentage", totalPaise: 120000, participants: [{ userId: asha, bp: 5000 }, { userId: bala, bp: 2500 }, { userId: chitra, bp: 2500 }] } });
    expect(await t.as(asha, "select user_id, amount_paise, input_value from public.expense_splits where expense_id=$1 and user_id=$2", [e2, asha])).toEqual([{ user_id: asha, amount_paise: "60000", input_value: "5000" }]);
    const e3 = await addExpense(asha, g, { amount: 120000, paidBy: chitra, req: { method: "shares", totalPaise: 120000, participants: [{ userId: asha, shares: 2 }, { userId: bala, shares: 1 }, { userId: chitra, shares: 3 }] } });
    expect((await t.as(asha, "select amount_paise from public.expense_splits where expense_id=$1 order by amount_paise", [e3])).map((r) => r.amount_paise)).toEqual(["20000", "40000", "60000"]);
    const e4 = await addExpense(chitra, g, { amount: 120000, paidBy: asha, req: { method: "custom", totalPaise: 120000, participants: [{ userId: asha, amountPaise: 50000 }, { userId: bala, amountPaise: 70000 }] } });
    // excluded participant (chitra) has no split row
    expect(await t.as(asha, "select * from public.expense_splits where expense_id=$1 and user_id=$2", [e4, chitra])).toHaveLength(0);
    const b = await balances(asha, g);
    expect(b.reduce((a, r) => a + Number(r.net_paise), 0)).toBe(0);
  });
  it("1 paisa split 2 ways is accepted as 1 and 0", async () => {
    const g = await newGroup(asha, [bala], "Tiny");
    await addExpense(asha, g, { amount: 1, paidBy: asha, req: { method: "equal", totalPaise: 1, participants: [{ userId: asha }, { userId: bala }] } });
    expect(await netOf(asha, g, asha)).toBe(0);
    expect(await netOf(asha, g, bala)).toBe(0);
  });
  it("stores description/place/notes fields and trims", async () => {
    const g = await newGroup(asha, [], "Fields");
    const [{ id }] = await t.as<{ id: string }>(asha,
      `select public.create_expense($1::uuid,'  Beach shack  '::text,5000::bigint,$2::uuid,'food'::text,'2026-12-02'::date,'  nice '::text,'equal'::text,$3::jsonb,'Baga'::text,15.5527::numeric,73.7517::numeric) as id`,
      [g, asha, toGroupJson([{ userId: asha, amountPaise: 5000, inputValue: null }])]);
    const [e] = await t.as(asha, "select description, notes, place_name, lat, lng, created_by, updated_by from public.expenses where id=$1", [id]);
    expect(e).toMatchObject({ description: "Beach shack", notes: "nice", place_name: "Baga", created_by: asha, updated_by: null });
    expect(Number(e.lat)).toBe(15.5527);
  });
});

describe("expenses: invalid input is rejected", () => {
  let g: string;
  beforeAll(async () => { g = await newGroup(asha, [bala], "Invalid"); });
  const L = (userId: string, amountPaise: number, inputValue: number | null = null): SplitLine => ({ userId, amountPaise, inputValue });

  it("sum mismatch", async () => {
    expect(await rawCreate(asha, g, 100, asha, "equal", [L(asha, 50), L(bala, 49)])).toMatch(/PF_SPLIT_SUM/);
    expect(await rawCreate(asha, g, 100, asha, "equal", [L(asha, 50), L(bala, 51)])).toMatch(/PF_SPLIT_SUM/);
  });
  it("duplicates, negatives, empty, non-members, payer not member", async () => {
    expect(await rawCreate(asha, g, 100, asha, "equal", [L(asha, 50), L(asha, 50)])).toMatch(/PF_DUPLICATE/);
    expect(await rawCreate(asha, g, 100, asha, "custom", [L(asha, 150, 150), L(bala, -50, -50)])).toMatch(/PF_SPLIT_NEGATIVE/);
    expect(await rawCreate(asha, g, 100, asha, "equal", [])).toMatch(/PF_NO_PARTICIPANTS/);
    expect(await rawCreate(asha, g, 100, asha, "equal", [L(dev, 100)])).toMatch(/PF_NOT_MEMBER/);
    expect(await rawCreate(asha, g, 100, dev, "equal", [L(asha, 100)])).toMatch(/PF_PAYER_NOT_MEMBER/);
  });
  it("amount <= 0 or too large", async () => {
    expect(await rawCreate(asha, g, 0, asha, "equal", [L(asha, 0)])).toMatch(/PF_AMOUNT/);
    expect(await rawCreate(asha, g, -100, asha, "equal", [L(asha, -100)])).toMatch(/PF_AMOUNT/);
    expect(await rawCreate(asha, g, 100000000001, asha, "equal", [L(asha, 100000000001)])).toMatch(/PF_AMOUNT/);
  });
  it("method-inconsistent splits (tampering)", async () => {
    expect(await rawCreate(asha, g, 100, asha, "equal", [L(asha, 90), L(bala, 10)])).toMatch(/PF_SPLIT_METHOD/);
    expect(await rawCreate(asha, g, 100, asha, "percentage", [L(asha, 90, 5000), L(bala, 10, 5000)])).toMatch(/PF_SPLIT_METHOD/);
    expect(await rawCreate(asha, g, 100, asha, "percentage", [L(asha, 50, 5000), L(bala, 50, 4000)])).toMatch(/PF_PERCENT_TOTAL/);
    expect(await rawCreate(asha, g, 100, asha, "percentage", [L(asha, 50), L(bala, 50)])).toMatch(/PF_SPLIT_METHOD/);
    expect(await rawCreate(asha, g, 100, asha, "shares", [L(asha, 80, 1), L(bala, 20, 1)])).toMatch(/PF_SPLIT_METHOD/);
    expect(await rawCreate(asha, g, 100, asha, "shares", [L(asha, 100, 0), L(bala, 0, 0)])).toMatch(/PF_SPLIT_METHOD/);
    expect(await rawCreate(asha, g, 100, asha, "custom", [L(asha, 60, 50), L(bala, 40, 40)])).toMatch(/PF_SPLIT_METHOD/);
    expect(await rawCreate(asha, g, 100, asha, "bogus", [L(asha, 100)])).toMatch(/PF_SPLIT_METHOD/);
  });
  it("bad category / description / place coordinates are rejected by constraints", async () => {
    const call = (cat: string, desc: string, lat: number | null, lng: number | null) => t.asErr(asha,
      `select public.create_expense($1::uuid,$2::text,100::bigint,$3::uuid,$4::text,null::date,null::text,'equal'::text,$5::jsonb,null::text,$6::numeric,$7::numeric)`,
      [g, desc, asha, cat, toGroupJson([L(asha, 100)]), lat, lng]);
    expect(await call("travel", "x", null, null)).toMatch(/check/i);
    expect(await call("food", "   ", null, null)).toMatch(/check/i);
    expect(await call("food", "x", 12, null)).toMatch(/check/i);
    expect(await call("food", "x", 91, 10)).toMatch(/check/i);
    expect(await call("food", "x", 10, 10)).toBe("");
  });
  it("nothing was committed by failed attempts except the one valid call", async () => {
    expect((await t.admin<{ n: string }>("select count(*) n from public.expenses where group_id=$1", [g]))[0].n).toBe("1");
  });
});

describe("deferred consistency trigger (direct SQL cannot desync)", () => {
  it("rejects an expense without splits and a mismatched splits edit at commit", async () => {
    const g = await newGroup(asha, [], "Trig");
    await expect(t.admin(
      "insert into public.expenses(group_id,description,amount_paise,paid_by,category,split_method,created_by) values ($1,'x',100,$2,'food','equal',$2)",
      [g, asha])).rejects.toThrow(/PF_NO_PARTICIPANTS/);
    const e = await addExpense(asha, g, { amount: 100, paidBy: asha, req: { method: "equal", totalPaise: 100, participants: [{ userId: asha }] } });
    await expect(t.admin("update public.expense_splits set amount_paise = 99 where expense_id=$1", [e])).rejects.toThrow(/PF_SPLIT_SUM/);
    await expect(t.admin("update public.expenses set amount_paise = 101 where id=$1", [e])).rejects.toThrow(/PF_SPLIT_SUM/);
    await expect(t.admin("delete from public.expense_splits where expense_id=$1", [e])).rejects.toThrow(/PF_NO_PARTICIPANTS/);
    // a transaction that changes both consistently is fine
    await t.admin("select 1"); // switch to superuser
    await t.db.exec(`begin; update public.expenses set amount_paise = 101 where id='${e}'; update public.expense_splits set amount_paise = 101 where expense_id='${e}'; commit;`);
    expect((await t.admin<{ amount_paise: string }>("select amount_paise from public.expense_splits where expense_id=$1", [e]))[0].amount_paise).toBe("101");
  });
});

describe("expense edit and delete", () => {
  it("edit replaces splits, sets updated_by, changes balances; permissions", async () => {
    const g = await newGroup(asha, [bala, chitra], "Edit");
    const e = await addExpense(bala, g, { amount: 30000, paidBy: bala, req: { method: "equal", totalPaise: 30000, participants: [{ userId: asha }, { userId: bala }, { userId: chitra }] } });
    expect(await netOf(asha, g, bala)).toBe(20000);
    const edit = (uid: string, amount: number) => {
      const out = splitEqual(amount, [asha, bala]);
      if (!out.ok) throw new Error();
      return t.asErr(uid, `select public.update_expense($1::uuid,'Edited'::text,$2::bigint,$3::uuid,'transport'::text,'2026-12-01'::date,null::text,'equal'::text,$4::jsonb)`,
        [e, amount, bala, toGroupJson(out.splits)]);
    };
    expect(await edit(chitra, 20000)).toMatch(/PF_FORBIDDEN/); // member, not creator
    expect(await edit(dev, 20000)).toMatch(/PF_FORBIDDEN/);
    expect(await edit(bala, 20000)).toBe("");   // creator
    expect(await edit(asha, 40000)).toBe("");   // admin
    const [row] = await t.as(asha, "select description, amount_paise, category, updated_by, created_by, updated_at > created_at as changed from public.expenses where id=$1", [e]);
    expect(row).toMatchObject({ description: "Edited", amount_paise: "40000", category: "transport", updated_by: asha, created_by: bala });
    expect(await t.as(asha, "select * from public.expense_splits where expense_id=$1", [e])).toHaveLength(2);
    expect(await netOf(asha, g, bala)).toBe(20000);
    expect(await netOf(asha, g, chitra)).toBe(0);
    expect(sumNets(await balances(asha, g).then((r) => r.map((x) => ({ net: Number(x.net_paise) }))))).toBe(0);
    // tampered edit is rejected and leaves data untouched
    expect(await t.asErr(bala, `select public.update_expense($1::uuid,'x'::text,100::bigint,$2::uuid,'food'::text,null::date,null::text,'equal'::text,$3::jsonb)`,
      [e, bala, toGroupJson([{ userId: bala, amountPaise: 99, inputValue: null }])])).toMatch(/PF_SPLIT_SUM/);
    expect((await t.as(asha, "select amount_paise from public.expenses where id=$1", [e]))[0].amount_paise).toBe("40000");
  });
  it("soft delete excludes from balances, keeps the row, permissions apply, no double delete", async () => {
    const g = await newGroup(asha, [bala, chitra], "Del");
    const e = await addExpense(bala, g, { amount: 9000, paidBy: bala, req: { method: "equal", totalPaise: 9000, participants: [{ userId: asha }, { userId: bala }, { userId: chitra }] } });
    expect(await t.asErr(chitra, "select public.delete_expense($1)", [e])).toMatch(/PF_FORBIDDEN/);
    await t.as(bala, "select public.delete_expense($1)", [e]);
    expect(await t.asErr(bala, "select public.delete_expense($1)", [e])).toMatch(/PF_NOT_FOUND/);
    expect((await balances(asha, g)).every((r) => r.net_paise === "0" && r.paid_paise === "0" && r.owed_paise === "0")).toBe(true);
    const [row] = await t.as(asha, "select deleted_at is not null as del, deleted_by from public.expenses where id=$1", [e]);
    expect(row).toEqual({ del: true, deleted_by: bala });
    // editing a deleted expense is not possible
    expect(await t.asErr(bala, `select public.update_expense($1::uuid,'x'::text,100::bigint,$2::uuid,'food'::text,null::date,null::text,'equal'::text,$3::jsonb)`,
      [e, bala, toGroupJson([{ userId: bala, amountPaise: 100, inputValue: null }])])).toMatch(/PF_NOT_FOUND/);
  });
  it("expenses involving a former member cannot be edited or deleted (balance freeze)", async () => {
    const g = await newGroup(asha, [bala], "Former");
    const e = await addExpense(asha, g, { amount: 200, paidBy: asha, req: { method: "equal", totalPaise: 200, participants: [{ userId: asha }, { userId: bala }] } });
    await t.as(bala, "select public.record_settlement($1,$2,$3,100::bigint)", [g, bala, asha]);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, bala]);
    expect(await t.asErr(asha, "select public.delete_expense($1)", [e])).toMatch(/PF_FORMER_MEMBER/);
    expect(await t.asErr(asha, `select public.update_expense($1::uuid,'x'::text,200::bigint,$2::uuid,'food'::text,null::date,null::text,'equal'::text,$3::jsonb)`,
      [e, asha, toGroupJson([{ userId: asha, amountPaise: 200, inputValue: null }])])).toMatch(/PF_FORMER_MEMBER/);
  });
  it("archived groups reject new money records", async () => {
    const g = await newGroup(asha, [bala], "Arch");
    await t.as(asha, "select public.update_group($1,'Arch'::text,null::text,'other'::text,null::date,null::date,null::text,null::text,'archived'::text)", [g]);
    expect(await rawCreate(asha, g, 100, asha, "equal", [{ userId: asha, amountPaise: 100, inputValue: null }])).toMatch(/PF_ARCHIVED/);
  });
});

describe("settlements", () => {
  let g: string;
  beforeAll(async () => {
    g = await newGroup(asha, [bala, chitra, dev], "Settle");
    // asha paid 400 for all four: bala, chitra, dev each owe 100; asha is owed 300
    await addExpense(asha, g, { amount: 40000, paidBy: asha, req: { method: "equal", totalPaise: 40000, participants: [asha, bala, chitra, dev].map((userId) => ({ userId })) } });
  });
  const settle = (uid: string, from: string, to: string, amount: number) =>
    t.asErr(uid, "select public.record_settlement($1::uuid,$2::uuid,$3::uuid,$4::bigint,null::date,'upi'::text)", [g, from, to, amount]);

  it("rejects every invalid case", async () => {
    expect(await settle(bala, bala, bala, 100)).toMatch(/PF_SAME_PARTY/);
    expect(await settle(bala, bala, asha, 0)).toMatch(/PF_AMOUNT/);
    expect(await settle(bala, bala, asha, -5)).toMatch(/PF_AMOUNT/);
    expect(await settle(bala, bala, asha, 10001)).toMatch(/PF_EXCEEDS_OWED/);
    expect(await settle(asha, asha, bala, 1)).toMatch(/PF_EXCEEDS_OWED/); // asha is owed, does not owe
    expect(await settle(bala, bala, ghost, 100)).toMatch(/PF_NOT_MEMBER/);
    expect(await settle(ghost, bala, asha, 100)).toMatch(/PF_FORBIDDEN/);
    expect(await settle(chitra, bala, asha, 100)).toMatch(/PF_FORBIDDEN/); // third party forging a payment
    expect(await settle(bala, bala, asha, 100000000001)).toMatch(/PF_AMOUNT/);
  });
  it("valid settlements by payer, payee and admin; balances update; cannot exceed remaining debt", async () => {
    expect(await settle(bala, bala, asha, 4000)).toBe("");     // payer
    expect(await netOf(asha, g, bala)).toBe(-6000);
    expect(await netOf(asha, g, asha)).toBe(30000 - 4000);
    expect(await settle(asha, chitra, asha, 10000)).toBe("");  // payee records receipt
    expect(await settle(asha, dev, asha, 5000)).toBe("");      // admin is also the payee here
    expect(await settle(bala, bala, asha, 6001)).toMatch(/PF_EXCEEDS_OWED/);
    expect(await settle(bala, bala, asha, 6000)).toBe("");
    expect(await netOf(asha, g, bala)).toBe(0);
    expect(await settle(bala, bala, asha, 1)).toMatch(/PF_EXCEEDS_OWED/); // nothing left
    const b = await balances(asha, g);
    expect(b.reduce((a, r) => a + Number(r.net_paise), 0)).toBe(0);
    expect(await t.as(asha, "select * from public.settlements where group_id=$1", [g])).toHaveLength(4);
  });
  it("admin may record between two other members", async () => {
    // dev still owes 5000; asha (admin) records dev -> chitra (chitra owes nothing but is a member)
    expect(await t.asErr(asha, "select public.record_settlement($1::uuid,$2::uuid,$3::uuid,2000::bigint)", [g, dev, chitra])).toBe("");
  });
  it("settlements never modify expenses", async () => {
    expect((await t.admin<{ n: string; s: string }>("select count(*) n, sum(amount_paise) s from public.expenses where group_id=$1", [g]))[0]).toEqual({ n: "1", s: "40000" });
  });
  it("simplified suggestions zero all balances when applied via the RPC", async () => {
    const g2 = await newGroup(asha, [bala, chitra, dev], "Apply");
    await addExpense(asha, g2, { amount: 100000, paidBy: asha, req: { method: "equal", totalPaise: 100000, participants: [asha, bala, chitra].map((userId) => ({ userId })) } });
    await addExpense(bala, g2, { amount: 33333, paidBy: bala, req: { method: "shares", totalPaise: 33333, participants: [{ userId: bala, shares: 1 }, { userId: chitra, shares: 2 }, { userId: dev, shares: 3 }] } });
    const nets = (await balances(asha, g2)).map((r) => ({ userId: r.user_id, net: Number(r.net_paise) }));
    const transfers = simplifyDebts(nets);
    expect(transfers.length).toBeLessThanOrEqual(3);
    for (const x of transfers) {
      await t.as(x.from, "select public.record_settlement($1::uuid,$2::uuid,$3::uuid,$4::bigint)", [g2, x.from, x.to, x.amountPaise]);
    }
    expect((await balances(asha, g2)).every((r) => r.net_paise === "0")).toBe(true);
  });
});

describe("balances: randomized cross-check of SQL against TS", () => {
  it("matches computeBalances; sum of nets is 0 through edits, deletes and settlements", async () => {
    const r = rng(7);
    for (let round = 0; round < 6; round++) {
      const users = [asha, bala, chitra, dev];
      const g = await newGroup(asha, users.slice(1), `Rand${round}`);
      const model: (BalanceExpense & { id: string })[] = [];
      const settlements: { paidBy: string; paidTo: string; amountPaise: number }[] = [];

      const mkReq = (total: number, parts: string[]): SplitRequest => {
        const m = r.pick(["equal", "percentage", "shares", "custom"] as const);
        if (m === "equal") return { method: m, totalPaise: total, participants: parts.map((userId) => ({ userId })) };
        if (m === "shares") return { method: m, totalPaise: total, participants: parts.map((userId) => ({ userId, shares: r.int(1, 7) })) };
        if (m === "percentage") {
          const cuts = Array.from({ length: parts.length - 1 }, () => r.int(0, 10000)).sort((a, b) => a - b);
          const all = [...cuts, 10000];
          return { method: m, totalPaise: total, participants: parts.map((userId, j) => ({ userId, bp: all[j] - (j ? all[j - 1] : 0) })) };
        }
        const base = splitEqual(total, parts);
        if (!base.ok) throw new Error();
        const a = base.splits.map((s) => s.amountPaise);
        if (a.length > 1) { const d = Math.min(a[0], r.int(0, 500)); a[0] -= d; a[1] += d; }
        return { method: m, totalPaise: total, participants: parts.map((userId, j) => ({ userId, amountPaise: a[j] })) };
      };

      for (let i = 0; i < 12; i++) {
        const total = r.int(1, 500000);
        const parts = r.shuffle(users).slice(0, r.int(1, 4));
        const req = mkReq(total, parts);
        const payer = r.pick(users);
        const id = await addExpense(r.pick(users), g, { amount: total, paidBy: payer, req });
        const out = computeSplit(req);
        if (!out.ok) throw new Error();
        model.push({ id, paidBy: payer, amountPaise: total, splits: out.splits.map((s) => ({ userId: s.userId, amountPaise: s.amountPaise })) });
      }
      // a few edits (as admin) and deletes
      for (const m of r.shuffle(model).slice(0, 3)) {
        const total = r.int(1, 500000);
        const parts = r.shuffle(users).slice(0, r.int(1, 4));
        const req = mkReq(total, parts);
        const out = computeSplit(req);
        if (!out.ok) throw new Error();
        const payer = r.pick(users);
        await t.as(asha, `select public.update_expense($1::uuid,'e'::text,$2::bigint,$3::uuid,'food'::text,null::date,null::text,$4::text,$5::jsonb)`,
          [m.id, total, payer, req.method, toGroupJson(out.splits)]);
        m.paidBy = payer; m.amountPaise = total;
        m.splits = out.splits.map((s) => ({ userId: s.userId, amountPaise: s.amountPaise }));
      }
      for (const m of r.shuffle(model).slice(0, 2)) {
        await t.as(asha, "select public.delete_expense($1)", [m.id]);
        m.deleted = true;
      }
      // settlements the RPC would accept
      for (let i = 0; i < 4; i++) {
        const cur = computeBalances(users, model, settlements);
        const debtors = cur.filter((x) => x.net < 0);
        if (!debtors.length) break;
        const d = r.pick(debtors);
        const to = r.pick(users.filter((u) => u !== d.userId));
        const amt = r.int(1, -d.net);
        await t.as(d.userId, "select public.record_settlement($1::uuid,$2::uuid,$3::uuid,$4::bigint)", [g, d.userId, to, amt]);
        settlements.push({ paidBy: d.userId, paidTo: to, amountPaise: amt });
      }
      const expected = computeBalances(users, model, settlements);
      const actual = await balances(asha, g);
      for (const e of expected) {
        const a = actual.find((x) => x.user_id === e.userId)!;
        expect({ p: Number(a.paid_paise), o: Number(a.owed_paise), s: Number(a.sent_paise), r: Number(a.received_paise), n: Number(a.net_paise) })
          .toEqual({ p: e.paid, o: e.owed, s: e.sent, r: e.received, n: e.net });
      }
      expect(actual.reduce((s, x) => s + Number(x.net_paise), 0)).toBe(0);
    }
  });
});

describe("my_group_summaries", () => {
  it("returns only my groups with my net and member count", async () => {
    const solo = await t.createUser("solo@x.com", "Solo", "solo_u");
    const mate = await t.createUser("mate@x.com", "Mate", "mate_u");
    const g = await newGroup(solo, [mate], "Summ");
    await addExpense(solo, g, { amount: 1000, paidBy: solo, req: { method: "equal", totalPaise: 1000, participants: [{ userId: solo }, { userId: mate }] } });
    expect(await t.as(solo, "select name, member_count, my_net_paise, role from public.my_group_summaries()")).toEqual([
      { name: "Summ", member_count: 2, my_net_paise: "500", role: "admin" }]);
    expect((await t.as(mate, "select my_net_paise from public.my_group_summaries()"))[0].my_net_paise).toBe("-500");
    const stranger = await t.createUser("str@x.com", "Str", "stranger");
    expect(await t.as(stranger, "select * from public.my_group_summaries()")).toHaveLength(0);
  });
});

describe("search_users", () => {
  const u: string[] = [];
  beforeAll(async () => {
    u.push(await t.createUser("sam.one@mail.com", "Samir Khan", "samir_k"));
    u.push(await t.createUser("sam.two@mail.com", "Sameera Rao", "sam_r"));
    u.push(await t.createUser("underscore@mail.com", "Under Score", "xyz_abc"));
    u.push(await t.createUser("xyzzabc@mail.com", "Other One", "xyzzabc"));
    for (let i = 0; i < 25; i++) await t.createUser(`bulk${i}@mail.com`, `Bulkuser ${i}`, `bulkuser${String(i).padStart(2, "0")}`);
  });
  it("returns only id, full_name, username, avatar_url", async () => {
    const rows = await t.as(asha, "select * from public.search_users('samir')");
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(["avatar_url", "full_name", "id", "username"]);
  });
  it("prefix on username and on any word of the name; case-insensitive", async () => {
    expect((await t.as(asha, "select username from public.search_users('SAM')")).map((r) => r.username)).toEqual(["sam_r", "samir_k"]);
    expect((await t.as(asha, "select username from public.search_users('khan')")).map((r) => r.username)).toEqual(["samir_k"]);
    expect(await t.as(asha, "select * from public.search_users('amir')")).toHaveLength(0); // not infix
  });
  it("email only by exact match, never partial", async () => {
    expect((await t.as(asha, "select username from public.search_users('sam.one@mail.com')")).map((r) => r.username)).toEqual(["samir_k"]);
    expect((await t.as(asha, "select username from public.search_users('SAM.ONE@MAIL.COM')")).map((r) => r.username)).toEqual(["samir_k"]);
    expect(await t.as(asha, "select * from public.search_users('sam.one@mail')")).toHaveLength(0);
    expect(await t.as(asha, "select * from public.search_users('sam.one')")).toHaveLength(0);
    expect(await t.as(asha, "select * from public.search_users('@mail.com')")).toHaveLength(0);
  });
  it("escapes LIKE wildcards", async () => {
    expect((await t.as(asha, "select username from public.search_users('xyz_a')")).map((r) => r.username)).toEqual(["xyz_abc"]);
    expect(await t.as(asha, "select * from public.search_users('%%')")).toHaveLength(0);
    expect(await t.as(asha, "select * from public.search_users('__')")).toHaveLength(0);
  });
  it("min length, excludes self, caps at 20, skips non-onboarded", async () => {
    expect(await t.as(asha, "select * from public.search_users('s')")).toHaveLength(0);
    expect(await t.as(asha, "select * from public.search_users('asha')")).toHaveLength(0);
    expect(await t.as(bala, "select * from public.search_users('asha')")).toHaveLength(1);
    expect(await t.as(asha, "select * from public.search_users('bulkuser')")).toHaveLength(20);
    expect(await t.as(asha, "select * from public.search_users('ghost@x.com')")).toHaveLength(0);
  });
  it("hides active members of the given group; requires membership", async () => {
    const g = await newGroup(asha, [u[0]], "SearchG");
    expect((await t.as(asha, "select username from public.search_users('sam', $1)", [g])).map((r) => r.username)).toEqual(["sam_r"]);
    expect(await t.asErr(dev, "select * from public.search_users('sam', $1)", [g])).toMatch(/PF_FORBIDDEN/);
  });
  it("never exposes phone or UPI", async () => {
    await t.as(u[0], "insert into public.profile_payment_details(user_id, upi_id, phone) values ($1,'samir@ybl','+919999999999')", [u[0]]);
    expect(JSON.stringify(await t.as(asha, "select * from public.search_users('samir')"))).not.toMatch(/samir@ybl|9999999999/);
  });
});

describe("privileges on functions", () => {
  it("private functions and trigger functions are not callable by API roles", async () => {
    expect(await t.asErr(asha, "select private.require_user()")).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "select private.group_balances_core(array[gen_random_uuid()])")).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "select public.handle_new_user()")).toMatch(/permission denied/i);
  });
});
