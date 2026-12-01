/**
 * PostgREST does not send the SQL a human would write. These tests run the statement shapes it generates
 * (json_to_recordset bodies, `ON CONFLICT ... DO UPDATE SET <every inserted column>`, named-argument RPC calls)
 * as `authenticated`, so column-level grants are exercised exactly as in production.
 *
 * Regression: `.upsert()` on profile_payment_details made PostgREST emit `SET user_id = EXCLUDED.user_id, ...`,
 * but `authenticated` only has UPDATE on (phone, upi_id) -> 42501 in production.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { TestDb } from "./harness";

let t: TestDb;
let asha: string, bala: string;

beforeAll(async () => {
  t = await TestDb.create();
  asha = await t.createUser("asha@x.com", "Asha Rao", "asha");
  bala = await t.createUser("bala@x.com", "Bala Kumar", "bala_k");
});

/** INSERT shape for a JSON body with the given columns (PostgREST `.insert()` / `.upsert()`). */
function insertShape(table: string, cols: Record<string, string>, onConflict?: { target: string; setAll: boolean }) {
  const names = Object.keys(cols).map((c) => `"${c}"`).join(", ");
  const defs = Object.entries(cols).map(([c, ty]) => `"${c}" ${ty}`).join(", ");
  const conflict = onConflict
    ? ` ON CONFLICT("${onConflict.target}") DO UPDATE SET ${Object.keys(cols).map((c) => `"${c}" = EXCLUDED."${c}"`).join(", ")}`
    : "";
  return `INSERT INTO ${table}(${names}) SELECT ${names} FROM json_to_recordset($1) AS _(${defs})${conflict} RETURNING 1 AS _`;
}

const ppdCols = { user_id: "uuid", phone: "text", upi_id: "text" };

describe("direct writes the API role is allowed, in PostgREST shapes", () => {
  it("INSERT into profile_payment_details (own row)", async () => {
    const sql = insertShape("public.profile_payment_details", ppdCols);
    await t.as(asha, sql, [JSON.stringify([{ user_id: asha, phone: null, upi_id: "asha@okaxis" }])]);
    const [r] = await t.as<{ upi_id: string }>(asha, "select upi_id from public.profile_payment_details where user_id=$1", [asha]);
    expect(r.upi_id).toBe("asha@okaxis");
  });

  it("UPSERT with SET of every inserted column is DENIED (user_id is not updatable): why the app uses an RPC", async () => {
    const sql = insertShape("public.profile_payment_details", ppdCols, { target: "user_id", setAll: true });
    const err = await t.asErr(asha, sql, [JSON.stringify([{ user_id: asha, phone: null, upi_id: "new@okaxis" }])]);
    expect(err).toMatch(/permission denied/i);
  });

  it("UPSERT limited to the updatable columns works (the only safe upsert shape)", async () => {
    const sql = `INSERT INTO public.profile_payment_details("user_id","phone","upi_id") SELECT "user_id","phone","upi_id" FROM json_to_recordset($1) AS _(user_id uuid, phone text, upi_id text)
      ON CONFLICT("user_id") DO UPDATE SET "phone" = EXCLUDED."phone", "upi_id" = EXCLUDED."upi_id" RETURNING 1 AS _`;
    await t.as(asha, sql, [JSON.stringify([{ user_id: asha, phone: "+919876543210", upi_id: "new@okaxis" }])]);
    const [r] = await t.as<{ upi_id: string }>(asha, "select upi_id from public.profile_payment_details where user_id=$1", [asha]);
    expect(r.upi_id).toBe("new@okaxis");
  });

  it("UPDATE profile_payment_details via json_populate_record", async () => {
    const sql = `UPDATE public.profile_payment_details SET "upi_id" = _."upi_id" FROM (SELECT * FROM json_populate_record(null::public.profile_payment_details, $1)) _ WHERE profile_payment_details.user_id = $2 RETURNING 1 AS _`;
    await t.as(asha, sql, [JSON.stringify({ upi_id: "third@okaxis" }), asha]);
    const [r] = await t.as<{ upi_id: string }>(asha, "select upi_id from public.profile_payment_details where user_id=$1", [asha]);
    expect(r.upi_id).toBe("third@okaxis");
  });

  it("UPDATE profiles (granted columns) via json_populate_record; ids and others are not writable", async () => {
    const ok = `UPDATE public.profiles SET "full_name" = _."full_name" FROM (SELECT * FROM json_populate_record(null::public.profiles, $1)) _ WHERE profiles.id = $2 RETURNING 1 AS _`;
    await t.as(asha, ok, [JSON.stringify({ full_name: "Asha R" }), asha]);
    expect((await t.admin<{ full_name: string }>("select full_name from public.profiles where id=$1", [asha]))[0].full_name).toBe("Asha R");
    // the "all columns of the body" shape would include id: denied
    const all = `UPDATE public.profiles SET "id" = _."id" FROM (SELECT * FROM json_populate_record(null::public.profiles, $1)) _ WHERE profiles.id = $2`;
    expect(await t.asErr(asha, all, [JSON.stringify({ id: asha }), asha])).toMatch(/permission denied/i);
    // someone else's row: RLS makes it a no-op
    const rows = await t.as(asha, ok + "", [JSON.stringify({ full_name: "Hacked" }), bala]);
    expect(rows).toHaveLength(0);
  });

  it("DELETE own payment details; other users' rows are untouched", async () => {
    await t.as(bala, insertShape("public.profile_payment_details", ppdCols), [JSON.stringify([{ user_id: bala, phone: null, upi_id: "bala@ybl" }])]);
    const del = `DELETE FROM public.profile_payment_details WHERE "user_id" = $1 RETURNING 1 AS _`;
    expect(await t.as(asha, del, [bala])).toHaveLength(0);
    expect(await t.as(bala, del, [bala])).toHaveLength(1);
  });

  it("writes that RLS or grants forbid stay forbidden in the same shapes", async () => {
    // inserting a row for someone else
    expect(await t.asErr(asha, insertShape("public.profile_payment_details", ppdCols), [JSON.stringify([{ user_id: bala, phone: null, upi_id: "x@ybl" }])])).toMatch(/row-level|permission/i);
    // anything on the group tables
    const col: Record<string, string> = { "public.groups": "name", "public.group_members": "role", "public.expenses": "description", "public.expense_splits": "amount_paise", "public.settlements": "notes" };
    for (const table of Object.keys(col)) {
      const err = await t.asErr(asha, `INSERT INTO ${table} SELECT * FROM json_populate_recordset(null::${table}, $1)`, ["[]"]);
      expect(err, table).toMatch(/permission denied/i);
      expect(await t.asErr(asha, `UPDATE ${table} SET ${col[table]} = ${col[table]}`), table).toMatch(/permission denied/i);
      expect(await t.asErr(asha, `DELETE FROM ${table}`), table).toMatch(/permission denied/i);
    }
  });
});

describe("RPC calls in PostgREST's named-argument shape", () => {
  const call = (fn: string, args: Record<string, string>, body: object) => {
    const defs = Object.entries(args).map(([k, ty]) => `"${k}" ${ty}`).join(", ");
    const named = Object.keys(args).map((k) => `"${k}" := _."${k}"`).join(", ");
    return { sql: `SELECT "public"."${fn}"(${named}) AS result FROM json_to_record($1) AS _(${defs})`, body: JSON.stringify(body) };
  };

  it("save_my_profile (what onboarding calls)", async () => {
    const c = call("save_my_profile", { p_full_name: "text", p_username: "text", p_upi_id: "text", p_phone: "text" },
      { p_full_name: "Asha Rao", p_username: "asha", p_upi_id: "asha@okaxis", p_phone: null });
    await t.as(asha, c.sql, [c.body]);
    const [r] = await t.as<{ upi_id: string }>(asha, "select upi_id from public.profile_payment_details where user_id=$1", [asha]);
    expect(r.upi_id).toBe("asha@okaxis");
  });

  it("create_group, create_expense with optional place arguments omitted and given", async () => {
    const g = call("create_group", { p_name: "text" }, { p_name: "Goa" });
    const [{ result: gid }] = await t.as<{ result: string }>(asha, g.sql, [g.body]);
    await t.as(asha, "select public.add_group_member($1, $2)", [gid, bala]);
    const split = [{ user_id: asha, amount_paise: 500, input_value: null }, { user_id: bala, amount_paise: 500, input_value: null }];
    const types = {
      p_group_id: "uuid", p_description: "text", p_amount_paise: "bigint", p_paid_by: "uuid", p_category: "text",
      p_expense_date: "date", p_notes: "text", p_split_method: "text", p_splits: "jsonb",
    };
    const base = { p_group_id: gid, p_description: "Lunch", p_amount_paise: 1000, p_paid_by: asha, p_category: "food", p_expense_date: "2026-11-30", p_notes: null, p_split_method: "equal", p_splits: split };
    const c1 = call("create_expense", types, base);
    await t.as(asha, c1.sql, [c1.body]);
    const c2 = call("create_expense", { ...types, p_place_name: "text", p_lat: "numeric", p_lng: "numeric" },
      { ...base, p_place_name: "Baga Beach, Goa", p_lat: 15.5553, p_lng: 73.7517 });
    await t.as(asha, c2.sql, [c2.body]);
    const rows = await t.admin<{ place_name: string | null }>("select place_name from public.expenses order by created_at, place_name nulls first");
    expect(rows.map((r) => r.place_name).sort()).toEqual([null, "Baga Beach, Goa"].sort());
  });
});
