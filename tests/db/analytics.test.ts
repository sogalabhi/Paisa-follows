import { beforeAll, describe, expect, it } from "vitest";
import { TestDb } from "./harness";
import { addExpense, addPersonal, balances, equalReq, newGroup } from "./util";

let t: TestDb;
let asha: string, bala: string, chitra: string, outsider: string;
let g: string, g2: string;

interface GA {
  total_paise: number; expense_count: number;
  categories: { category: string; total_paise: number; count: number }[];
  daily: { date: string; total_paise: number }[];
  members: { user_id: string; paid_paise: number; consumed_paise: number; net_paise: number }[];
  recent: { id: string; description: string }[];
}
interface MA {
  total_paise: number; shared_paise: number; personal_paise: number; expense_count: number;
  categories: { category: string; total_paise: number }[];
  daily: { date: string; total_paise: number }[];
  groups: { group_id: string; name: string; paid_paise: number; consumed_paise: number; net_paise: number; personal_paise: number }[];
  recent: { description: string; is_personal: boolean; mine_paise: number }[];
}
const ga = async (uid: string, gid = g, a: Record<string, unknown> = {}): Promise<GA> => {
  const params: unknown[] = [gid]; let sql = "select public.group_analytics(p_group_id => $1::uuid";
  for (const [k, v] of Object.entries(a)) { params.push(v); sql += `, ${k} => $${params.length}`; }
  return (await t.as<{ r: GA }>(uid, sql + ") as r", params))[0].r;
};
const ma = async (uid: string, a: Record<string, unknown> = {}): Promise<MA> => {
  const params: unknown[] = []; let sql = "select public.my_analytics(";
  Object.entries(a).forEach(([k, v], i) => { params.push(v); sql += `${i ? ", " : ""}${k} => $${params.length}`; });
  return (await t.as<{ r: MA }>(uid, sql + ") as r", params))[0].r;
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

beforeAll(async () => {
  t = await TestDb.create();
  asha = await t.createUser("asha@x.com", "Asha", "asha");
  bala = await t.createUser("bala@x.com", "Bala", "bala_k");
  chitra = await t.createUser("chitra@x.com", "Chitra", "chitra");
  outsider = await t.createUser("o@x.com", "Out", "outsider");
  g = await newGroup(t, asha, [bala, chitra], "Goa");
  g2 = await newGroup(t, asha, [bala], "Flat");
  const mk = (gid: string, uid: string, desc: string, amount: number, date: string, cat: string, ids: string[]) =>
    addExpense(t, uid, gid, { desc, amount, date, category: cat, paidBy: uid, req: equalReq(amount, ids) });
  await mk(g, asha, "Villa", 1_000_001, "2026-11-27", "stay", [asha, bala, chitra]); // 333334 / 333334 / 333333
  await mk(g, bala, "Dinner", 480_000, "2026-11-28", "food", [asha, bala, chitra]);
  await mk(g, bala, "Taxi", 90_001, "2026-11-28", "transport", [bala, chitra]);       // 45001 / 45000
  await mk(g, chitra, "Parasail", 300_000, "2026-11-30", "activities", [asha, chitra]);
  await mk(g2, asha, "Wifi", 150_000, "2026-11-29", "others", [asha, bala]);
  await addPersonal(t, bala, g, { amount: 500_000, date: "2026-11-28", category: "shopping", desc: "Bala gift" });
  await addPersonal(t, chitra, g, { amount: 7_777, date: "2026-11-29", category: "food", desc: "Chitra snack" });
  await addPersonal(t, bala, g2, { amount: 11_100, date: "2026-11-29", category: "food", desc: "Bala tea" });
});

describe("group_analytics", () => {
  it("members only", async () => {
    expect(await t.asErr(outsider, "select public.group_analytics($1)", [g])).toMatch(/PF_FORBIDDEN/);
  });
  it("totals exclude personal expenses, for every viewer", async () => {
    const expected = 1_000_001 + 480_000 + 90_001 + 300_000;
    for (const u of [asha, bala, chitra]) {
      const r = await ga(u);
      expect(r.total_paise).toBe(expected);
      expect(r.expense_count).toBe(4);
      expect(sum(r.categories.map((c) => c.total_paise))).toBe(expected);
      expect(sum(r.daily.map((d) => d.total_paise))).toBe(expected);
      expect(r.categories.map((c) => c.category)).not.toContain("shopping");
    }
  });
  it("matches the group's balances: paid and consumed per member, sums equal the total", async () => {
    const r = await ga(asha);
    const bal = await balances(t, asha, g);
    for (const m of r.members) {
      const b = bal.find((x) => x.user_id === m.user_id)!;
      expect(String(m.paid_paise)).toBe(b.paid_paise);
      expect(String(m.consumed_paise)).toBe(b.owed_paise);
      expect(m.net_paise).toBe(m.paid_paise - m.consumed_paise);
    }
    expect(sum(r.members.map((m) => m.paid_paise))).toBe(r.total_paise);
    expect(sum(r.members.map((m) => m.consumed_paise))).toBe(r.total_paise);
    expect(sum(r.members.map((m) => m.net_paise))).toBe(0);
  });
  it("categories are sorted by amount; daily by date", async () => {
    const r = await ga(asha);
    expect(r.categories.map((c) => c.category)).toEqual(["stay", "food", "activities", "transport"]);
    expect(r.daily.map((d) => d.date)).toEqual(["2026-11-27", "2026-11-28", "2026-11-30"]);
    expect(r.daily[1].total_paise).toBe(480_000 + 90_001);
  });
  it("filters: date range, category, member; everything updates together", async () => {
    const d = await ga(asha, g, { p_from: "2026-11-28", p_to: "2026-11-28" });
    expect(d.total_paise).toBe(570_001);
    expect(d.expense_count).toBe(2);
    expect(sum(d.members.map((m) => m.paid_paise))).toBe(570_001);
    const c = await ga(asha, g, { p_category: "food" });
    expect(c.total_paise).toBe(480_000);
    expect(c.categories).toHaveLength(1);
    // chitra paid or shares: villa, dinner, taxi, parasail; asha shares villa, dinner, parasail
    expect((await ga(asha, g, { p_member: chitra })).expense_count).toBe(4);
    expect((await ga(asha, g, { p_member: chitra, p_category: "transport" })).total_paise).toBe(90_001);
    expect((await ga(asha, g, { p_from: "2027-01-01" })).total_paise).toBe(0);
  });
  it("empty result is well-formed", async () => {
    const r = await ga(asha, g, { p_category: "nope" });
    expect(r).toMatchObject({ total_paise: 0, expense_count: 0, categories: [], daily: [], members: [], recent: [] });
  });
  it("recent lists the 5 newest shared expenses only", async () => {
    const r = await ga(bala);
    expect(r.recent.map((x) => x.description)).toEqual(["Parasail", "Taxi", "Dinner", "Villa"]);
  });
});

describe("my_analytics (my spending)", () => {
  it("= my shares of shared expenses + my own personal expenses, across groups", async () => {
    const r = await ma(bala);
    const shared = 333_334 + 160_000 + 45_001 + 75_000; // villa, dinner, taxi (bala is first of [bala, chitra]), wifi (150000 / 2)
    expect(r.shared_paise).toBe(shared);
    expect(r.personal_paise).toBe(500_000 + 11_100);
    expect(r.total_paise).toBe(shared + 511_100);
    expect(sum(r.categories.map((c) => c.total_paise))).toBe(r.total_paise);
    expect(sum(r.daily.map((d) => d.total_paise))).toBe(r.total_paise);
    expect(sum(r.groups.map((x) => x.consumed_paise))).toBe(r.total_paise);
  });
  it("never includes anyone else's personal expenses", async () => {
    const forAsha = await ma(asha);
    expect(forAsha.personal_paise).toBe(0);
    expect(forAsha.recent.some((x) => x.is_personal)).toBe(false);
    const forChitra = await ma(chitra);
    expect(forChitra.personal_paise).toBe(7_777);
  });
  it("personal expenses never change per-group net", async () => {
    const r = await ma(bala);
    for (const row of r.groups) {
      const bal = await balances(t, bala, row.group_id);
      const mine = bal.find((x) => x.user_id === bala)!;
      expect(String(row.net_paise)).toBe(mine.net_paise); // no settlements in this data set
    }
  });
  it("group, date, category and member filters", async () => {
    expect((await ma(bala, { p_group_id: g2 })).total_paise).toBe(75_000 + 11_100);
    expect((await ma(bala, { p_group_id: g, p_category: "shopping" })).total_paise).toBe(500_000);
    expect((await ma(bala, { p_from: "2026-11-29", p_to: "2026-11-29" })).total_paise).toBe(75_000 + 11_100);
    // member filter: expenses chitra paid or shares (bala's own personal ones drop out)
    const withChitra = await ma(bala, { p_member: chitra });
    expect(withChitra.personal_paise).toBe(0);
    expect(withChitra.total_paise).toBe(333_334 + 160_000 + 45_001);
  });
  it("group filter requires membership; empty is well-formed", async () => {
    expect(await t.asErr(outsider, "select public.my_analytics($1)", [g])).toMatch(/PF_FORBIDDEN/);
    const r = await ma(outsider);
    expect(r).toMatchObject({ total_paise: 0, expense_count: 0, categories: [], daily: [], groups: [], recent: [] });
  });
  it("an expense I paid but have no share in is counted for paid, not for spending", async () => {
    const g3 = await newGroup(t, asha, [bala], "Gift");
    await addExpense(t, asha, g3, { desc: "Gift for Bala", amount: 100_000, paidBy: asha, req: equalReq(100_000, [bala]) });
    const r = await ma(asha, { p_group_id: g3 });
    expect(r.total_paise).toBe(0);
    expect(r.groups[0]).toMatchObject({ paid_paise: 100_000, consumed_paise: 0, net_paise: 100_000 });
  });
});
