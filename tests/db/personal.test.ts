import { beforeAll, describe, expect, it } from "vitest";
import { TestDb } from "./harness";
import { addExpense, addPersonal, balances, equalReq, newGroup } from "./util";

let t: TestDb;
let asha: string, bala: string, chitra: string, outsider: string;
let gid: string;

beforeAll(async () => {
  t = await TestDb.create();
  asha = await t.createUser("asha@x.com", "Asha Rao", "asha");
  bala = await t.createUser("bala@x.com", "Bala Kumar", "bala_k");
  chitra = await t.createUser("chitra@x.com", "Chitra Iyer", "chitra");
  outsider = await t.createUser("out@x.com", "Out Sider", "outsider");
  gid = await newGroup(t, asha, [bala, chitra], "Goa");
});

const sumNet = async (uid: string, g: string) =>
  (await balances(t, uid, g)).reduce((a, r) => a + BigInt(r.net_paise), 0n);

describe("personal expenses: shape", () => {
  it("creates exactly one split for the creator, flagged personal, paid by the creator", async () => {
    const id = await addPersonal(t, bala, gid, { amount: 55000 });
    const [e] = await t.admin("select is_personal, split_method, paid_by, created_by, amount_paise from public.expenses where id=$1", [id]);
    expect(e).toMatchObject({ is_personal: true, split_method: "personal", paid_by: bala, created_by: bala, amount_paise: "55000" });
    const splits = await t.admin("select user_id, amount_paise, input_value from public.expense_splits where expense_id=$1", [id]);
    expect(splits).toEqual([{ user_id: bala, amount_paise: "55000", input_value: null }]);
  });

  it("rejects personal expenses with the wrong payer, extra people, wrong amount or non-null input", async () => {
    const call = (uid: string, paidBy: string, splits: unknown, amount = 1000) =>
      t.asErr(uid,
        `select public.create_expense($1::uuid,'x'::text,$2::bigint,$3::uuid,'food'::text,'2026-11-30'::date,null::text,'personal'::text,$4::jsonb)`,
        [gid, amount, paidBy, JSON.stringify(splits)]);
    const me = (extra: object = {}) => ({ user_id: bala, amount_paise: 1000, input_value: null, ...extra });
    expect(await call(bala, asha, [me()])).toMatch(/PF_PERSONAL/); // someone else pays
    expect(await call(bala, bala, [me(), { user_id: asha, amount_paise: 0, input_value: null }])).toMatch(/PF_PERSONAL/);
    expect(await call(bala, bala, [{ ...me(), user_id: asha }])).toMatch(/PF_PERSONAL/); // split for someone else
    expect(await call(bala, bala, [me({ amount_paise: 999 })])).toMatch(/PF_PERSONAL/);
    expect(await call(bala, bala, [me({ input_value: 1000 })])).toMatch(/PF_PERSONAL/);
    expect(await call(bala, bala, [])).toMatch(/PF_PERSONAL/);
    expect(await call(bala, bala, [me()], 0)).toMatch(/PF_AMOUNT/);
  });

  it("a shared method cannot be smuggled in as personal, and personal cannot go through the shared path", async () => {
    // 'equal' with a single self split is a normal shared expense, not personal
    const id = await addExpense(t, bala, gid, { amount: 1000, paidBy: bala, req: equalReq(1000, [bala]) });
    expect((await t.admin("select is_personal from public.expenses where id=$1", [id]))[0]).toEqual({ is_personal: false });
  });

  it("table constraints hold for direct writes (superuser bypasses RLS, not checks)", async () => {
    await expect(t.admin(
      `insert into public.expenses (group_id, description, amount_paise, paid_by, category, split_method, is_personal, created_by)
       values ($1,'x',100,$2,'food','equal',true,$2)`, [gid, bala])).rejects.toThrow(/expenses_personal_method/);
    await expect(t.admin(
      `insert into public.expenses (group_id, description, amount_paise, paid_by, category, split_method, is_personal, created_by)
       values ($1,'x',100,$2,'food','personal',true,$3)`, [gid, asha, bala])).rejects.toThrow(/expenses_personal_payer/);
  });

  it("the deferred trigger blocks a personal expense whose split is for someone else", async () => {
    await expect(t.db.exec(`
      begin;
      with e as (insert into public.expenses (group_id, description, amount_paise, paid_by, category, split_method, is_personal, created_by)
                 values ('${gid}','x',100,'${bala}','food','personal',true,'${bala}') returning id)
      insert into public.expense_splits (expense_id, group_id, user_id, amount_paise)
        select id, '${gid}', '${asha}', 100 from e;
      commit;`)).rejects.toThrow(/PF_PERSONAL/);
    await t.db.exec("rollback;").catch(() => undefined);
  });
});

describe("personal expenses: privacy (RLS)", () => {
  let pid: string;
  beforeAll(async () => {
    pid = await addPersonal(t, chitra, gid, { amount: 77700, desc: "Secret gift" });
  });

  it("the creator sees it, with its split", async () => {
    expect(await t.as(chitra, "select id from public.expenses where id=$1", [pid])).toHaveLength(1);
    expect(await t.as(chitra, "select 1 from public.expense_splits where expense_id=$1", [pid])).toHaveLength(1);
  });

  it("other members (including the group admin) cannot see the expense or its split", async () => {
    for (const other of [asha, bala]) {
      expect(await t.as(other, "select id from public.expenses where id=$1", [pid])).toHaveLength(0);
      expect(await t.as(other, "select 1 from public.expense_splits where expense_id=$1", [pid])).toHaveLength(0);
      expect(await t.as(other, "select 1 from public.expenses where description='Secret gift'")).toHaveLength(0);
      expect(await t.as(other, "select 1 from public.expense_splits where user_id=$1", [chitra])).toHaveLength(
        // only chitra's splits on shared expenses (none yet in this group) may be visible
        (await t.admin("select 1 from public.expense_splits s join public.expenses e on e.id=s.expense_id where s.user_id=$1 and not e.is_personal", [chitra])).length);
    }
    expect(await t.as(outsider, "select id from public.expenses where id=$1", [pid])).toHaveLength(0);
    expect(await t.anon("select id from public.expenses").catch(() => [])).toHaveLength(0);
  });

  it("others cannot edit or delete it, not even an admin; the error does not reveal it exists", async () => {
    const upd = (uid: string) => t.asErr(uid,
      `select public.update_expense($1::uuid,'hax'::text,100::bigint,$2::uuid,'food'::text,'2026-11-30'::date,null::text,'equal'::text,$3::jsonb)`,
      [pid, asha, JSON.stringify([{ user_id: asha, amount_paise: 100, input_value: null }])]);
    expect(await upd(asha)).toMatch(/PF_NOT_FOUND/);
    expect(await upd(bala)).toMatch(/PF_NOT_FOUND/);
    expect(await t.asErr(asha, "select public.delete_expense($1)", [pid])).toMatch(/PF_NOT_FOUND/);
    expect((await t.admin("select description, deleted_at from public.expenses where id=$1", [pid]))[0])
      .toEqual({ description: "Secret gift", deleted_at: null });
  });

  it("an admin cannot turn someone else's shared expense into that person's personal one", async () => {
    const sid = await addExpense(t, bala, gid, { amount: 3000, paidBy: bala, req: equalReq(3000, [bala, asha]) });
    const err = await t.asErr(asha,
      `select public.update_expense($1::uuid,'x'::text,3000::bigint,$2::uuid,'food'::text,'2026-11-30'::date,null::text,'personal'::text,$3::jsonb)`,
      [sid, asha, JSON.stringify([{ user_id: asha, amount_paise: 3000, input_value: null }])]);
    expect(err).toMatch(/PF_FORBIDDEN/);
  });

  it("is invisible to a removed member's former group-mates and gone for the removed member too", async () => {
    const g2 = await newGroup(t, asha, [bala], "Temp");
    const p2 = await addPersonal(t, bala, g2, { amount: 100 });
    await t.as(asha, "select public.remove_group_member($1,$2)", [g2, bala]);
    expect(await t.as(bala, "select 1 from public.expenses where id=$1", [p2])).toHaveLength(0); // left: no access
    expect(await t.as(asha, "select 1 from public.expenses where id=$1", [p2])).toHaveLength(0);
  });
});

describe("personal expenses: no effect on group money", () => {
  it("balances, totals and summaries are unchanged and nets still sum to 0", async () => {
    const g = await newGroup(t, asha, [bala, chitra], "Money");
    await addExpense(t, asha, g, { amount: 90000, paidBy: asha, req: equalReq(90000, [asha, bala, chitra]) });
    const before = await balances(t, asha, g);
    const sumBefore = await sumNet(asha, g);
    const summaryBefore = await t.as(bala, "select my_net_paise from public.my_group_summaries() where group_id=$1", [g]);

    await addPersonal(t, bala, g, { amount: 123456 });
    await addPersonal(t, chitra, g, { amount: 99 });
    await addPersonal(t, asha, g, { amount: 5_000_000 });

    expect(await balances(t, asha, g)).toEqual(before);
    expect(await sumNet(asha, g)).toBe(0n);
    expect(sumBefore).toBe(0n);
    expect(await t.as(bala, "select my_net_paise from public.my_group_summaries() where group_id=$1", [g])).toEqual(summaryBefore);
    const paid = (await balances(t, asha, g)).reduce((a, r) => a + BigInt(r.paid_paise), 0n);
    expect(paid).toBe(90000n); // group total spent ignores personal
  });

  it("a personal payer with nothing shared stays at zero and can still be removed", async () => {
    const g = await newGroup(t, asha, [bala], "Solo");
    await addPersonal(t, bala, g, { amount: 40000 });
    const row = (await balances(t, asha, g)).find((r) => r.user_id === bala)!;
    expect(row).toMatchObject({ paid_paise: "0", owed_paise: "0", net_paise: "0" });
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, bala]);
  });

  it("settlements are validated against shared balances only", async () => {
    const g = await newGroup(t, asha, [bala], "Settle");
    await addExpense(t, asha, g, { amount: 10000, paidBy: asha, req: equalReq(10000, [asha, bala]) });
    await addPersonal(t, bala, g, { amount: 9_000_000 });
    // bala owes 5000; a huge personal spend must not change what can be settled
    expect(await t.asErr(bala, "select public.record_settlement($1,$2,$3,5001)", [g, bala, asha])).toMatch(/PF_EXCEEDS_OWED/);
    await t.as(bala, "select public.record_settlement($1,$2,$3,5000)", [g, bala, asha]);
    expect(await sumNet(asha, g)).toBe(0n);
  });

  it("a deleted personal expense stops counting in trip spend", async () => {
    const g = await newGroup(t, asha, [bala], "Del");
    const id = await addPersonal(t, bala, g, { amount: 700 });
    await t.as(bala, "select public.delete_expense($1)", [id]);
    const [r] = await t.as<{ personal_paise: string }>(bala, "select * from public.my_trip_spend($1)", [g]);
    expect(r.personal_paise).toBe("0");
  });
});

describe("my trip spend", () => {
  it("= my share of shared expenses + my own personal expenses; others' personal never leak in", async () => {
    const g = await newGroup(t, asha, [bala, chitra], "Trip");
    await addExpense(t, asha, g, { amount: 100000, paidBy: asha, req: equalReq(100000, [asha, bala, chitra]) }); // 33334/33333/33333
    await addExpense(t, bala, g, { amount: 50000, paidBy: bala, req: equalReq(50000, [bala, chitra]) });        // 25000 each
    await addPersonal(t, chitra, g, { amount: 12345 });
    await addPersonal(t, chitra, g, { amount: 600 });
    await addPersonal(t, bala, g, { amount: 7_000_000 });

    const spend = async (u: string) => (await t.as<{ shared_paise: string; personal_paise: string }>(u, "select * from public.my_trip_spend($1)", [g]))[0];
    expect(await spend(chitra)).toEqual({ shared_paise: String(33333 + 25000), personal_paise: "12945" });
    expect(await spend(asha)).toEqual({ shared_paise: "33334", personal_paise: "0" });
    expect(await spend(bala)).toEqual({ shared_paise: String(33333 + 25000), personal_paise: "7000000" });
  });

  it("is members-only", async () => {
    expect(await t.asErr(outsider, "select * from public.my_trip_spend($1)", [gid])).toMatch(/PF_FORBIDDEN/);
  });
});

describe("switching between shared and personal", () => {
  it("shared -> personal -> shared keeps invariants, and balances follow", async () => {
    const g = await newGroup(t, asha, [bala], "Switch");
    const id = await addExpense(t, bala, g, { amount: 20000, paidBy: bala, req: equalReq(20000, [bala, asha]) });
    expect(Number((await balances(t, asha, g)).find((r) => r.user_id === asha)!.net_paise)).toBe(-10000);

    await t.as(bala, `select public.update_expense($1::uuid,'Mine'::text,20000::bigint,$2::uuid,'food'::text,'2026-11-30'::date,null::text,'personal'::text,$3::jsonb)`,
      [id, bala, JSON.stringify([{ user_id: bala, amount_paise: 20000, input_value: null }])]);
    expect((await t.admin("select is_personal, split_method from public.expenses where id=$1", [id]))[0]).toEqual({ is_personal: true, split_method: "personal" });
    expect(await t.admin("select 1 from public.expense_splits where expense_id=$1", [id])).toHaveLength(1);
    expect(Number((await balances(t, asha, g)).find((r) => r.user_id === asha)!.net_paise)).toBe(0);
    expect(await t.as(asha, "select 1 from public.expenses where id=$1", [id])).toHaveLength(0);

    await t.as(bala, `select public.update_expense($1::uuid,'Shared again'::text,20000::bigint,$2::uuid,'food'::text,'2026-11-30'::date,null::text,'equal'::text,$3::jsonb)`,
      [id, bala, JSON.stringify([{ user_id: bala, amount_paise: 10000, input_value: null }, { user_id: asha, amount_paise: 10000, input_value: null }])]);
    expect((await t.admin("select is_personal, split_method from public.expenses where id=$1", [id]))[0]).toEqual({ is_personal: false, split_method: "equal" });
    expect(Number((await balances(t, asha, g)).find((r) => r.user_id === asha)!.net_paise)).toBe(-10000);
    expect(await sumNet(asha, g)).toBe(0n);
  });

  it("personal-flag edits still go through the invariants", async () => {
    const g = await newGroup(t, asha, [bala], "Switch2");
    const id = await addPersonal(t, bala, g, { amount: 500 });
    // claiming personal but paid by someone else
    expect(await t.asErr(bala,
      `select public.update_expense($1::uuid,'x'::text,500::bigint,$2::uuid,'food'::text,'2026-11-30'::date,null::text,'personal'::text,$3::jsonb)`,
      [id, asha, JSON.stringify([{ user_id: bala, amount_paise: 500, input_value: null }])])).toMatch(/PF_PERSONAL/);
    // shared with a two-person split but wrong sum
    expect(await t.asErr(bala,
      `select public.update_expense($1::uuid,'x'::text,500::bigint,$2::uuid,'food'::text,'2026-11-30'::date,null::text,'equal'::text,$3::jsonb)`,
      [id, bala, JSON.stringify([{ user_id: bala, amount_paise: 100, input_value: null }, { user_id: asha, amount_paise: 100, input_value: null }])])).toMatch(/PF_SPLIT_SUM/);
  });
});
