import { beforeAll, describe, expect, it } from "vitest";
import { TestDb, toGroupJson } from "./harness";
import { addExpense, addPersonal, equalReq, newGroup } from "./util";
import { computeSplit } from "@/lib/money";

let t: TestDb;
let asha: string, bala: string, chitra: string, outsider: string;
let g: string;

interface Row { id: string; description: string; amount_paise: number; is_personal: boolean; expense_date: string; splits: { user_id: string }[] }
interface Result { total: number; shared_paise: number; rows: Row[] }

const search = async (uid: string, args: Record<string, unknown> = {}, group = g): Promise<Result> => {
  const params: unknown[] = [group];
  let sql = "select public.search_expenses(p_group_id => $1::uuid";
  for (const [k, v] of Object.entries(args)) { params.push(v); sql += `, ${k} => $${params.length}`; }
  sql += ") as r";
  const [{ r }] = await t.as<{ r: Result }>(uid, sql, params);
  return r;
};
const ids = (r: Result) => r.rows.map((x) => x.description);

beforeAll(async () => {
  t = await TestDb.create();
  asha = await t.createUser("asha@x.com", "Asha", "asha");
  bala = await t.createUser("bala@x.com", "Bala", "bala_k");
  chitra = await t.createUser("chitra@x.com", "Chitra", "chitra");
  outsider = await t.createUser("o@x.com", "Out", "outsider");
  g = await newGroup(t, asha, [bala, chitra], "Goa");

  const mk = (uid: string, desc: string, amount: number, date: string, cat: string, paidBy: string, ids: string[]) =>
    addExpense(t, uid, g, { desc, amount, date, category: cat, paidBy, req: equalReq(amount, ids) });
  await mk(asha, "Villa stay", 1_200_000, "2026-11-27", "stay", asha, [asha, bala, chitra]);
  await mk(bala, "Dinner at 100% Shack", 480_000, "2026-11-28", "food", bala, [asha, bala, chitra]);
  await mk(bala, "Taxi_airport", 90_000, "2026-11-28", "transport", bala, [bala, chitra]);
  await mk(chitra, "Parasailing", 300_000, "2026-11-29", "activities", chitra, [asha, chitra]);
  // custom split
  const out = computeSplit({ method: "custom", totalPaise: 240_000, participants: [{ userId: asha, amountPaise: 40_000 }, { userId: bala, amountPaise: 200_000 }] });
  if (!out.ok) throw new Error("setup");
  await t.as(asha, `select public.create_expense($1::uuid,'Scooters'::text,240000::bigint,$2::uuid,'transport'::text,'2026-11-29'::date,null::text,'custom'::text,$3::jsonb)`,
    [g, asha, toGroupJson(out.splits)]);
  await addPersonal(t, bala, g, { desc: "Bala souvenirs", amount: 55_000, date: "2026-11-30", category: "shopping" });
  await addPersonal(t, chitra, g, { desc: "Chitra secret", amount: 66_000, date: "2026-11-30", category: "shopping" });
});

describe("search_expenses: access", () => {
  it("rejects non-members and shows only your own personal expenses", async () => {
    expect(await t.asErr(outsider, "select public.search_expenses($1)", [g])).toMatch(/PF_FORBIDDEN/);
    const forBala = await search(bala);
    expect(ids(forBala)).toContain("Bala souvenirs");
    expect(ids(forBala)).not.toContain("Chitra secret");
    const forAsha = await search(asha);
    expect(ids(forAsha)).not.toContain("Bala souvenirs");
    expect(ids(forAsha)).not.toContain("Chitra secret");
    expect(forAsha.total).toBe(5);
  });
  it("total counts only visible rows (no leak through counts)", async () => {
    expect((await search(asha)).total).toBe(5);
    expect((await search(bala)).total).toBe(6);
    expect((await search(asha, { p_scope: "personal" })).total).toBe(0);
  });
  it("shared_paise ignores personal expenses", async () => {
    expect((await search(bala)).shared_paise).toBe(1_200_000 + 480_000 + 90_000 + 300_000 + 240_000);
  });
});

describe("search_expenses: filters", () => {
  it("search is case-insensitive substring and escapes LIKE wildcards", async () => {
    expect(ids(await search(asha, { p_q: "VILLA" }))).toEqual(["Villa stay"]);
    expect(ids(await search(asha, { p_q: "sail" }))).toEqual(["Parasailing"]);
    expect(ids(await search(asha, { p_q: "%" }))).toEqual(["Dinner at 100% Shack"]);   // not "match everything"
    expect(ids(await search(asha, { p_q: "_" }))).toEqual(["Taxi_airport"]);            // not "any one char"
    expect(ids(await search(asha, { p_q: "100%" }))).toEqual(["Dinner at 100% Shack"]);
    expect(ids(await search(asha, { p_q: "\\" }))).toEqual([]);
    expect(ids(await search(asha, { p_q: "x'; drop table expenses;--" }))).toEqual([]);
    expect((await search(asha, { p_q: "   " })).total).toBe(5);
  });
  it("search cannot reveal another member's personal expense", async () => {
    expect((await search(asha, { p_q: "secret" })).total).toBe(0);
    expect((await search(bala, { p_q: "secret" })).total).toBe(0);
    expect((await search(chitra, { p_q: "secret" })).total).toBe(1);
  });
  it("date range is inclusive", async () => {
    expect(ids(await search(asha, { p_from: "2026-11-28", p_to: "2026-11-28", p_sort: "oldest" }))).toEqual(["Dinner at 100% Shack", "Taxi_airport"]);
    expect((await search(asha, { p_from: "2026-11-29" })).total).toBe(2);
    expect((await search(asha, { p_to: "2026-11-27" })).total).toBe(1);
  });
  it("category, paid by, participant", async () => {
    expect((await search(asha, { p_category: "transport" })).total).toBe(2);
    expect(ids(await search(asha, { p_paid_by: chitra }))).toEqual(["Parasailing"]);
    // bala is in: villa, dinner, taxi, scooters
    expect((await search(asha, { p_participant: bala })).total).toBe(4);
    expect(ids(await search(asha, { p_participant: bala, p_paid_by: asha }))).toEqual(expect.arrayContaining(["Villa stay", "Scooters"]));
  });
  it("amount range is inclusive on both ends", async () => {
    expect((await search(asha, { p_min: 300_000, p_max: 480_000 })).total).toBe(2);
    expect((await search(asha, { p_min: 480_001 })).total).toBe(1);
    expect((await search(asha, { p_max: 90_000 })).total).toBe(1);
  });
  it("split method and scope", async () => {
    expect(ids(await search(asha, { p_method: "custom" }))).toEqual(["Scooters"]);
    expect((await search(asha, { p_method: "equal" })).total).toBe(4);
    expect((await search(asha, { p_method: "percentage" })).total).toBe(0);
    expect(ids(await search(bala, { p_scope: "personal" }))).toEqual(["Bala souvenirs"]);
    expect((await search(bala, { p_scope: "shared" })).total).toBe(5);
    expect(ids(await search(bala, { p_method: "personal" }))).toEqual(["Bala souvenirs"]);
  });
  it("filters combine with AND", async () => {
    expect(ids(await search(asha, { p_category: "transport", p_min: 100_000 }))).toEqual(["Scooters"]);
    expect((await search(asha, { p_category: "food", p_q: "villa" })).total).toBe(0);
  });
  it("unknown values simply match nothing instead of erroring", async () => {
    expect((await search(asha, { p_category: "nope" })).total).toBe(0);
    expect((await search(asha, { p_method: "nope" })).total).toBe(0);
    expect((await search(asha, { p_sort: "nope" })).total).toBe(5);
  });
  it("rows carry their splits", async () => {
    const [villa] = (await search(asha, { p_q: "villa" })).rows;
    expect(villa.splits).toHaveLength(3);
  });
});

describe("search_expenses: sort and paging", () => {
  it("newest, oldest, highest, lowest", async () => {
    const newest = (await search(asha, { p_sort: "newest" })).rows.map((r) => r.expense_date);
    expect([...newest].sort().reverse()).toEqual(newest);
    const oldest = (await search(asha, { p_sort: "oldest" })).rows.map((r) => r.expense_date);
    expect([...oldest].sort()).toEqual(oldest);
    const hi = (await search(asha, { p_sort: "highest" })).rows.map((r) => Number(r.amount_paise));
    expect([...hi].sort((a, b) => b - a)).toEqual(hi);
    const lo = (await search(asha, { p_sort: "lowest" })).rows.map((r) => Number(r.amount_paise));
    expect([...lo].sort((a, b) => a - b)).toEqual(lo);
    expect(hi[0]).toBe(1_200_000);
    expect(lo[0]).toBe(90_000);
  });
  it("paging is stable and complete, and the limit is clamped", async () => {
    const all = (await search(asha, { p_sort: "highest" })).rows.map((r) => r.id);
    const p1 = (await search(asha, { p_sort: "highest", p_limit: 2, p_offset: 0 })).rows.map((r) => r.id);
    const p2 = (await search(asha, { p_sort: "highest", p_limit: 2, p_offset: 2 })).rows.map((r) => r.id);
    const p3 = (await search(asha, { p_sort: "highest", p_limit: 2, p_offset: 4 })).rows.map((r) => r.id);
    expect([...p1, ...p2, ...p3]).toEqual(all);
    expect((await search(asha, { p_limit: 0 })).rows).toHaveLength(1);
    expect((await search(asha, { p_limit: -5, p_offset: -3 })).rows).toHaveLength(1);
    expect((await search(asha, { p_offset: 99 })).rows).toHaveLength(0);
    expect((await search(asha, { p_offset: 99 })).total).toBe(5);
  });
  it("ties on amount are ordered deterministically", async () => {
    const g2 = await newGroup(t, asha, [bala], "Ties");
    for (let i = 0; i < 4; i++) await addExpense(t, asha, g2, { desc: `t${i}`, amount: 1000, paidBy: asha, req: equalReq(1000, [asha, bala]) });
    const a = (await search(asha, { p_sort: "highest" }, g2)).rows.map((r) => r.id);
    const b = (await search(asha, { p_sort: "highest" }, g2)).rows.map((r) => r.id);
    expect(a).toEqual(b);
  });
  it("soft-deleted expenses are excluded", async () => {
    const g3 = await newGroup(t, asha, [bala], "Del");
    const id = await addExpense(t, asha, g3, { desc: "gone", amount: 100, paidBy: asha, req: equalReq(100, [asha]) });
    await t.as(asha, "select public.delete_expense($1)", [id]);
    expect((await search(asha, {}, g3)).total).toBe(0);
  });
});
