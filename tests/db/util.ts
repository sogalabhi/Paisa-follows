import type { TestDb } from "./harness";
import { toGroupJson } from "./harness";
import { computeSplit, type SplitRequest } from "@/lib/money";

export async function newGroup(t: TestDb, admin: string, members: string[] = [], name = "Goa") {
  const [{ id }] = await t.as<{ id: string }>(admin, "select public.create_group($1::text) as id", [name]);
  for (const m of members) await t.as(admin, "select public.add_group_member($1, $2)", [id, m]);
  return id;
}

export interface ExpOpts {
  amount: number; paidBy: string; req: SplitRequest; desc?: string; category?: string; date?: string;
}
export async function addExpense(t: TestDb, uid: string, gid: string, o: ExpOpts) {
  const out = computeSplit(o.req);
  if (!out.ok) throw new Error(`split setup failed: ${out.code}`);
  const [{ id }] = await t.as<{ id: string }>(
    uid,
    `select public.create_expense($1::uuid,$2::text,$3::bigint,$4::uuid,$5::text,$6::date,$7::text,$8::text,$9::jsonb) as id`,
    [gid, o.desc ?? "Dinner", o.amount, o.paidBy, o.category ?? "food", o.date ?? "2026-11-30", null, o.req.method, toGroupJson(out.splits)],
  );
  return id;
}

export async function addPersonal(
  t: TestDb, uid: string, gid: string, o: { amount: number; desc?: string; category?: string; date?: string },
) {
  const [{ id }] = await t.as<{ id: string }>(
    uid,
    `select public.create_expense($1::uuid,$2::text,$3::bigint,$4::uuid,$5::text,$6::date,null::text,'personal'::text,$7::jsonb) as id`,
    [gid, o.desc ?? "Souvenirs", o.amount, uid, o.category ?? "shopping", o.date ?? "2026-11-30",
      JSON.stringify([{ user_id: uid, amount_paise: o.amount, input_value: null }])],
  );
  return id;
}

export const equalReq = (total: number, ids: string[]): SplitRequest =>
  ({ method: "equal", totalPaise: total, participants: ids.map((userId) => ({ userId })) });

export const balances = (t: TestDb, uid: string, gid: string) =>
  t.as<{ user_id: string; paid_paise: string; owed_paise: string; net_paise: string }>(
    uid, "select * from public.group_balances($1)", [gid]);
