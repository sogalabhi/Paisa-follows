import { beforeAll, describe, expect, it } from "vitest";
import { TestDb } from "./harness";
import { addExpense, balances, equalReq, newGroup } from "./util";

let t: TestDb;
let asha: string, bala: string, chitra: string, dev: string, ghost: string;

beforeAll(async () => {
  t = await TestDb.create();
  asha = await t.createUser("asha@x.com", "Asha Rao", "asha");
  bala = await t.createUser("bala@x.com", "Bala Kumar", "bala_k");
  chitra = await t.createUser("chitra@x.com", "Chitra Iyer", "chitra");
  dev = await t.createUser("dev@x.com", "Dev Patel", "dev");
  ghost = await t.createUser("ghost@x.com", null, null); // signed up, never onboarded
});

type Inv = { token: string; enabled: boolean };
const getInv = async (uid: string, gid: string) =>
  (await t.as<Inv>(uid, "select * from public.get_or_create_group_invite($1)", [gid]))[0];
const reset = async (uid: string, gid: string) => (await t.as<Inv>(uid, "select * from public.reset_group_invite($1)", [gid]))[0];
const setEnabled = async (uid: string, gid: string, on: boolean) =>
  (await t.as<Inv>(uid, "select * from public.set_group_invite_enabled($1, $2)", [gid, on]))[0];
const preview = async (token: string, uid?: string) => {
  const sql = "select * from public.preview_group_invite($1)";
  const rows = uid ? await t.as<Row>(uid, sql, [token]) : await t.anon<Row>(sql, [token]);
  expect(rows).toHaveLength(1);
  return rows[0];
};
type Row = { valid: boolean; group_name: string | null; group_type: string | null; member_count: number | null; inviter_first_name: string | null; already_member: boolean | null };
const join = (uid: string, token: string) => t.as<{ join_group_via_invite: string }>(uid, "select public.join_group_via_invite($1)", [token]);
const joinErr = (uid: string, token: string) => t.asErr(uid, "select public.join_group_via_invite($1)", [token]);
const INVALID: Row = { valid: false, group_name: null, group_type: null, member_count: null, inviter_first_name: null, already_member: null };
const statusOf = async (gid: string, uid: string) =>
  (await t.admin<{ status: string; role: string; left_at: string | null; added_by: string }>(
    "select status, role, left_at, added_by from public.group_members where group_id=$1 and user_id=$2", [gid, uid]))[0];

describe("admin RPCs", () => {
  it("get_or_create returns a 43-char base64url token, enabled, and is stable", async () => {
    const g = await newGroup(t, asha, [bala]);
    const a = await getInv(asha, g);
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.enabled).toBe(true);
    expect(await getInv(asha, g)).toEqual(a);
    expect(await t.admin("select 1 from public.group_invites where group_id=$1", [g])).toHaveLength(1);
  });

  it("tokens are unique across groups and look random", async () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 25; i++) tokens.add((await getInv(asha, await newGroup(t, asha))).token);
    expect(tokens.size).toBe(25);
  });

  it("only admins can use it: members, outsiders, anon and not-signed-in all fail", async () => {
    const g = await newGroup(t, asha, [bala]);
    for (const fn of ["get_or_create_group_invite($1)", "reset_group_invite($1)", "set_group_invite_enabled($1, true)"]) {
      expect(await t.asErr(bala, `select * from public.${fn}`, [g])).toMatch(/PF_FORBIDDEN/);
      expect(await t.asErr(chitra, `select * from public.${fn}`, [g])).toMatch(/PF_FORBIDDEN/);
      await expect(t.anon(`select * from public.${fn}`, [g])).rejects.toThrow(/permission denied/i);
    }
    expect(await t.admin("select 1 from public.group_invites where group_id=$1", [g])).toHaveLength(0);
    // a promoted member can
    await t.as(asha, "select public.set_member_role($1,$2,'admin')", [g, bala]);
    expect((await getInv(bala, g)).token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("a removed admin loses access", async () => {
    const g = await newGroup(t, asha, [bala]);
    await t.as(asha, "select public.set_member_role($1,$2,'admin')", [g, bala]);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, bala]);
    expect(await t.asErr(bala, "select * from public.get_or_create_group_invite($1)", [g])).toMatch(/PF_FORBIDDEN/);
  });

  it("reset gives a new token, keeps the enabled flag, and records who and when", async () => {
    const g = await newGroup(t, asha, [bala]);
    await t.as(asha, "select public.set_member_role($1,$2,'admin')", [g, bala]);
    const a = await getInv(asha, g);
    await setEnabled(asha, g, false);
    const b = await reset(bala, g);
    expect(b.token).not.toBe(a.token);
    expect(b.enabled).toBe(false);
    const [row] = await t.admin<{ created_by: string; rotated_at: string | null }>("select created_by, rotated_at from public.group_invites where group_id=$1", [g]);
    expect(row.created_by).toBe(bala);
    expect(row.rotated_at).not.toBeNull();
  });

  it("reset on a group with no link yet creates one", async () => {
    const g = await newGroup(t, asha);
    expect((await reset(asha, g)).token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("set_enabled toggles and creates the link when missing; null is rejected", async () => {
    const g = await newGroup(t, asha);
    expect(await setEnabled(asha, g, false)).toMatchObject({ enabled: false });
    expect(await setEnabled(asha, g, true)).toMatchObject({ enabled: true });
    expect(await t.asErr(asha, "select * from public.set_group_invite_enabled($1, null)", [g])).toMatch(/PF_INVITE_INVALID/);
  });

  it("requires sign-in (no auth.uid)", async () => {
    const g = await newGroup(t, asha);
    expect(await t.asErr("", "select * from public.get_or_create_group_invite($1)", [g])).toMatch(/PF_AUTH/);
  });
});

describe("RLS on group_invites", () => {
  it("admins read their own group's row; members, outsiders and other groups' admins read nothing", async () => {
    const g = await newGroup(t, asha, [bala]);
    const g2 = await newGroup(t, chitra);
    const { token } = await getInv(asha, g);
    await getInv(chitra, g2);
    expect(await t.as(asha, "select token from public.group_invites where group_id=$1", [g])).toEqual([{ token }]);
    expect(await t.as(asha, "select 1 from public.group_invites where group_id=$1", [g2])).toEqual([]); // not her group
    expect(await t.as(chitra, "select 1 from public.group_invites where group_id=$1", [g])).toEqual([]);
    expect(await t.as(bala, "select token from public.group_invites where group_id=$1", [g])).toEqual([]);
    expect(await t.as(dev, "select token from public.group_invites where group_id=$1", [g])).toEqual([]);
  });

  it("anon cannot read the table at all", async () => {
    await expect(t.anon("select * from public.group_invites")).rejects.toThrow(/permission denied/i);
  });

  it("nobody can write directly, even an admin", async () => {
    const g = await newGroup(t, asha);
    const { token } = await getInv(asha, g);
    expect(await t.asErr(asha, "update public.group_invites set token = repeat('a',43) where group_id=$1", [g])).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "update public.group_invites set enabled = false where group_id=$1", [g])).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "delete from public.group_invites where group_id=$1", [g])).toMatch(/permission denied/i);
    expect(await t.asErr(asha, "insert into public.group_invites(group_id, token, created_by) values ($1, repeat('b',43), $2)", [g, asha])).toMatch(/permission denied/i);
    expect((await getInv(asha, g)).token).toBe(token);
  });

  it("the token cannot be reached through groups or group_members, for admins or members", async () => {
    const g = await newGroup(t, asha, [bala]);
    const { token } = await getInv(asha, g);
    for (const uid of [asha, bala]) {
      const rows = await t.as(uid, "select to_jsonb(g) as j from public.groups g where id=$1", [g]);
      expect(JSON.stringify(rows)).not.toContain(token);
      const m = await t.as(uid, "select to_jsonb(m) as j from public.group_members m where group_id=$1", [g]);
      expect(JSON.stringify(m)).not.toContain(token);
      const s = await t.as(uid, "select * from public.my_group_summaries()");
      expect(JSON.stringify(s)).not.toContain(token);
    }
  });

  it("the preview and join RPCs are the only invite functions anon can run", async () => {
    const g = await newGroup(t, asha);
    const { token } = await getInv(asha, g);
    await expect(t.anon("select * from public.preview_group_invite($1)", [token])).resolves.toHaveLength(1);
    await expect(t.anon("select public.join_group_via_invite($1)", [token])).rejects.toThrow(/permission denied/i);
    await expect(t.anon("select private.new_invite_token()")).rejects.toThrow(/permission denied/i);
    expect(await t.asErr(asha, "select private.new_invite_token()")).toMatch(/permission denied/i);
  });
});

describe("preview_group_invite", () => {
  it("shows only name, type, count, inviter first name and membership, to anon and signed-in callers", async () => {
    const g = await newGroup(t, asha, [bala], "Coorg trip");
    await t.as(asha, "select public.update_group($1,'Coorg trip',null,'trip',null,null,null)", [g]);
    const { token } = await getInv(asha, g);
    const expected = { valid: true, group_name: "Coorg trip", group_type: "trip", member_count: 2, inviter_first_name: "Asha" };
    expect(await preview(token)).toEqual({ ...expected, already_member: false });
    expect(await preview(token, chitra)).toEqual({ ...expected, already_member: false });
    expect(await preview(token, bala)).toEqual({ ...expected, already_member: true });
    expect(Object.keys(await preview(token))).toEqual(["valid", "group_name", "group_type", "member_count", "inviter_first_name", "already_member"]);
  });

  it("counts only active members", async () => {
    const g = await newGroup(t, asha, [bala, chitra]);
    const { token } = await getInv(asha, g);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, chitra]);
    expect((await preview(token)).member_count).toBe(2);
    expect((await preview(token, chitra)).already_member).toBe(false); // removed is not a member
  });

  it("unknown, malformed, disabled, archived and reset-away tokens are all the same generic result", async () => {
    const g = await newGroup(t, asha, [bala]);
    const old = (await getInv(asha, g)).token;
    const results: Row[] = [];
    results.push(await preview("x".repeat(43)));                 // unknown, well formed
    results.push(await preview("short"));                         // malformed
    results.push(await preview(""));
    await setEnabled(asha, g, false);
    results.push(await preview(old));                             // disabled
    await setEnabled(asha, g, true);
    const fresh = (await reset(asha, g)).token;
    results.push(await preview(old));                             // killed by reset
    expect((await preview(fresh)).valid).toBe(true);
    await t.admin("update public.groups set status='archived' where id=$1", [g]);
    results.push(await preview(fresh));                           // archived
    results.push(await preview(fresh, bala));                     // archived, even for a member
    for (const r of results) expect(r).toEqual(INVALID);
    await expect(t.anon("select * from public.preview_group_invite(null)")).resolves.toEqual([INVALID]);
  });

  it("does not take or return group ids, so it cannot enumerate groups", async () => {
    const g = await newGroup(t, asha);
    expect(await t.asErr(chitra, "select * from public.preview_group_invite($1::uuid)", [g])).toMatch(/does not exist|function/i);
  });
});

describe("join_group_via_invite", () => {
  it("adds a new member with role member, added_by = the link's creator, and returns the group id", async () => {
    const g = await newGroup(t, asha);
    const { token } = await getInv(asha, g);
    const [r] = await join(bala, token);
    expect(r.join_group_via_invite).toBe(g);
    expect(await statusOf(g, bala)).toMatchObject({ status: "active", role: "member", left_at: null, added_by: asha });
    // and the new member can now read the group, but still not the token
    expect(await t.as(bala, "select id from public.groups where id=$1", [g])).toHaveLength(1);
    expect(await t.as(bala, "select token from public.group_invites where group_id=$1", [g])).toEqual([]);
  });

  it("is idempotent for an active member and does not change their role", async () => {
    const g = await newGroup(t, asha, [bala]);
    await t.as(asha, "select public.set_member_role($1,$2,'admin')", [g, bala]);
    const { token } = await getInv(asha, g);
    const before = await statusOf(g, bala);
    expect((await join(bala, token))[0].join_group_via_invite).toBe(g);
    expect((await join(asha, token))[0].join_group_via_invite).toBe(g);
    expect(await statusOf(g, bala)).toEqual(before);
    expect(await t.admin("select 1 from public.group_members where group_id=$1", [g])).toHaveLength(2);
  });

  it("reactivates a removed member on the same row, as a plain member, with history intact", async () => {
    const g = await newGroup(t, asha, [bala, chitra]);
    await t.as(asha, "select public.set_member_role($1,$2,'admin')", [g, chitra]);
    await addExpense(t, asha, g, { amount: 30000, paidBy: asha, req: equalReq(30000, [asha, bala, chitra]) });
    // Chitra pays Asha her share, so she is at zero and can be removed
    await t.as(chitra, "select public.record_settlement($1,$2,$3,10000,null,null)", [g, chitra, asha]);
    await t.as(bala, "select public.record_settlement($1,$2,$3,10000,null,null)", [g, bala, asha]);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, chitra]);
    const [{ id: rowId }] = await t.admin<{ id: string }>("select id from public.group_members where group_id=$1 and user_id=$2", [g, chitra]);
    const { token } = await getInv(asha, g);
    await join(chitra, token);
    expect(await statusOf(g, chitra)).toMatchObject({ status: "active", role: "member", left_at: null, added_by: asha });
    const [{ id: after }] = await t.admin<{ id: string }>("select id from public.group_members where group_id=$1 and user_id=$2", [g, chitra]);
    expect(after).toBe(rowId);
    // their old expense split and settlement are still there
    expect(await t.admin("select 1 from public.expense_splits where group_id=$1 and user_id=$2", [g, chitra])).toHaveLength(1);
    expect(await t.admin("select 1 from public.settlements where group_id=$1 and paid_by=$2", [g, chitra])).toHaveLength(1);
  });

  it("nets still sum to zero after a rejoin, and the rejoiner starts at zero", async () => {
    const g = await newGroup(t, asha, [bala, chitra]);
    await addExpense(t, asha, g, { amount: 30000, paidBy: asha, req: equalReq(30000, [asha, bala, chitra]) });
    await t.as(chitra, "select public.record_settlement($1,$2,$3,10000,null,null)", [g, chitra, asha]);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, chitra]);
    const { token } = await getInv(asha, g);
    await join(chitra, token);
    const nets = await balances(t, asha, g);
    expect(nets.reduce((a, r) => a + BigInt(r.net_paise), 0n)).toBe(0n);
    expect(nets.find((r) => r.user_id === chitra)?.net_paise).toBe("0");
    // and she can take part in a new expense straight away
    await addExpense(t, asha, g, { amount: 9000, paidBy: chitra, req: equalReq(9000, [asha, bala, chitra]), desc: "Tea" });
    const after = await balances(t, asha, g);
    expect(after.reduce((a, r) => a + BigInt(r.net_paise), 0n)).toBe(0n);
  });

  it("rejects an unknown, malformed, disabled, reset-away or archived link, all with the same error", async () => {
    const g = await newGroup(t, asha);
    const old = (await getInv(asha, g)).token;
    const errs = [
      await joinErr(bala, "y".repeat(43)),
      await joinErr(bala, "bad"),
      await t.asErr(bala, "select public.join_group_via_invite(null)"),
    ];
    await setEnabled(asha, g, false);
    errs.push(await joinErr(bala, old));
    await setEnabled(asha, g, true);
    const fresh = (await reset(asha, g)).token;
    errs.push(await joinErr(bala, old));
    await t.admin("update public.groups set status='archived' where id=$1", [g]);
    errs.push(await joinErr(bala, fresh));
    for (const e of errs) expect(e).toMatch(/^PF_INVITE_INVALID/);
    expect(new Set(errs.map((e) => e.replace(/^(PF_INVITE_INVALID).*/, "$1"))).size).toBe(1);
    expect(await t.admin("select 1 from public.group_members where group_id=$1 and user_id=$2", [g, bala])).toHaveLength(0);
  });

  it("a reset kills the old link and the new one works", async () => {
    const g = await newGroup(t, asha);
    const old = (await getInv(asha, g)).token;
    const fresh = (await reset(asha, g)).token;
    expect(await joinErr(bala, old)).toMatch(/PF_INVITE_INVALID/);
    expect(await joinErr(bala, fresh)).toBe("");
  });

  it("a disabled link can be switched back on", async () => {
    const g = await newGroup(t, asha);
    const { token } = await getInv(asha, g);
    await setEnabled(asha, g, false);
    expect(await joinErr(bala, token)).toMatch(/PF_INVITE_INVALID/);
    await setEnabled(asha, g, true);
    expect(await joinErr(bala, token)).toBe("");
  });

  it("an archived group cannot be joined, even by a removed member", async () => {
    const g = await newGroup(t, asha, [bala]);
    const { token } = await getInv(asha, g);
    await t.as(asha, "select public.remove_group_member($1,$2)", [g, bala]);
    await t.admin("update public.groups set status='archived' where id=$1", [g]);
    expect(await joinErr(bala, token)).toMatch(/PF_INVITE_INVALID/);
    expect((await statusOf(g, bala)).status).toBe("removed");
  });

  it("needs an onboarded, signed-in caller", async () => {
    const g = await newGroup(t, asha);
    const { token } = await getInv(asha, g);
    expect(await joinErr(ghost, token)).toMatch(/PF_NOT_ONBOARDED/);
    expect(await t.asErr("", "select public.join_group_via_invite($1)", [token])).toMatch(/PF_AUTH/);
    await expect(t.anon("select public.join_group_via_invite($1)", [token])).rejects.toThrow(/permission denied/i);
    expect(await t.admin("select 1 from public.group_members where group_id=$1 and user_id=$2", [g, ghost])).toHaveLength(0);
  });
});

describe("abuse guard", () => {
  it("allows 20 joins in an hour, rejects the 21st, and still lets existing memberships through", async () => {
    const busy = await t.createUser("busy@x.com", "Busy Bee", "busy_bee");
    const links: { gid: string; token: string }[] = [];
    for (let i = 0; i < 22; i++) {
      const gid = await newGroup(t, asha, [], `G${i}`);
      links.push({ gid, token: (await getInv(asha, gid)).token });
    }
    for (let i = 0; i < 20; i++) expect(await joinErr(busy, links[i].token)).toBe("");
    expect(await joinErr(busy, links[20].token)).toMatch(/^PF_INVITE_LIMIT/);
    expect(await t.admin("select 1 from public.group_members where group_id=$1 and user_id=$2", [links[20].gid, busy])).toHaveLength(0);
    // already in: idempotent success, not counted
    expect(await joinErr(busy, links[3].token)).toBe("");
    // joins older than an hour stop counting
    await t.admin("update public.group_members set joined_at = now() - interval '2 hours' where user_id=$1", [busy]);
    expect(await joinErr(busy, links[20].token)).toBe("");
  });

  it("is per user", async () => {
    const g = await newGroup(t, asha);
    expect(await joinErr(dev, (await getInv(asha, g)).token)).toBe("");
  });
});
