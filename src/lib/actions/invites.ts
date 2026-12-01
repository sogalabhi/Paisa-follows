"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { fail, logServerError, toUserMessage, type ActionResult } from "@/lib/errors";
import { uuidSchema } from "@/lib/validation/schemas";
import { INVITE_COOKIE, isInviteToken } from "@/lib/invite";
import { parseInviteRows, type GroupInvite } from "@/lib/data/invite";

async function authed() {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  return { supabase, user };
}

const tokenSchema = z.string().refine(isInviteToken, { message: "Invalid invite" });

/** Forget the remembered invite (declined, joined, or the link turned out to be invalid). */
export async function clearInviteCookie(): Promise<void> {
  (await cookies()).delete(INVITE_COOKIE);
}

/** Join through a link. This is a server action (POST), never a GET, so link previews and prefetches can't join anyone. */
export async function joinViaInvite(token: unknown): Promise<ActionResult<{ groupId: string }>> {
  const t = tokenSchema.safeParse(token);
  if (!t.success) return fail(toUserMessage({ message: "PF_INVITE_INVALID" }));
  const { supabase, user } = await authed();
  if (!user) return fail("Please sign in again.");
  const { data, error } = await supabase.rpc("join_group_via_invite", { p_token: t.data });
  const id = uuidSchema.safeParse(data);
  if (error || !id.success) {
    logServerError("joinViaInvite", error ?? { code: "SHAPE", message: "no group id" });
    return fail(toUserMessage(error));
  }
  await clearInviteCookie();
  revalidatePath("/");
  revalidatePath(`/groups/${id.data}`, "layout");
  return { ok: true, data: { groupId: id.data } };
}

const inviteOp = z.object({ groupId: uuidSchema });

async function adminInviteRpc(
  fn: "reset_group_invite" | "set_group_invite_enabled", groupId: unknown, extra: Record<string, unknown>, success: string,
): Promise<ActionResult<GroupInvite>> {
  const p = inviteOp.safeParse({ groupId });
  if (!p.success) return fail("That request wasn't valid.");
  const { supabase, user } = await authed();
  if (!user) return fail("Please sign in again.");
  const { data, error } = await supabase.rpc(fn, { p_group_id: p.data.groupId, ...extra });
  const invite = parseInviteRows(data);
  if (error || !invite) {
    logServerError(fn, error ?? { code: "SHAPE", message: "unexpected shape" });
    return fail(toUserMessage(error));
  }
  return { ok: true, data: invite, message: success };
}

export async function resetInviteLink(groupId: unknown): Promise<ActionResult<GroupInvite>> {
  return adminInviteRpc("reset_group_invite", groupId, {}, "New link ready. The old one no longer works.");
}

export async function setInviteEnabled(groupId: unknown, enabled: unknown): Promise<ActionResult<GroupInvite>> {
  const e = z.boolean().safeParse(enabled);
  if (!e.success) return fail("That request wasn't valid.");
  return adminInviteRpc("set_group_invite_enabled", groupId, { p_enabled: e.data }, e.data ? "Invite link is on." : "Invite link is off.");
}
