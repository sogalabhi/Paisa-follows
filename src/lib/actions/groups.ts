"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { fail, logServerError, toUserMessage, type ActionResult } from "@/lib/errors";
import { groupSchema, uuidSchema } from "@/lib/validation/schemas";
import { zodFieldErrors } from "@/lib/validation/util";

async function authed() {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  return { supabase, user };
}

export async function createGroup(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = groupSchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const { supabase, user } = await authed();
  if (!user) return fail("Please sign in again.");
  const g = parsed.data;
  const { data, error } = await supabase.rpc("create_group", {
    p_name: g.name, p_description: g.description ?? null, p_group_type: g.groupType,
    p_start_date: g.groupType === "trip" ? (g.startDate ?? null) : null,
    p_end_date: g.groupType === "trip" ? (g.endDate ?? null) : null,
    p_photos_album_url: g.groupType === "trip" ? (g.photosAlbumUrl ?? null) : null,
  });
  if (error || typeof data !== "string") {
    logServerError("createGroup", error);
    return fail(toUserMessage(error));
  }
  revalidatePath("/");
  return { ok: true, data: { id: data }, message: "Group created." };
}

export async function updateGroup(groupId: unknown, input: unknown): Promise<ActionResult> {
  const id = uuidSchema.safeParse(groupId);
  const parsed = groupSchema.safeParse(input);
  if (!id.success) return fail("That group wasn't found.");
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const { supabase, user } = await authed();
  if (!user) return fail("Please sign in again.");
  const { data: cur } = await supabase.from("groups").select("avatar_url, status").eq("id", id.data).maybeSingle();
  if (!cur) return fail("That group wasn't found.");
  const g = parsed.data;
  const trip = g.groupType === "trip";
  const { error } = await supabase.rpc("update_group", {
    p_group_id: id.data, p_name: g.name, p_description: g.description ?? null, p_group_type: g.groupType,
    p_start_date: trip ? (g.startDate ?? null) : null, p_end_date: trip ? (g.endDate ?? null) : null,
    p_photos_album_url: trip ? (g.photosAlbumUrl ?? null) : null, p_avatar_url: cur.avatar_url, p_status: cur.status,
  });
  if (error) {
    logServerError("updateGroup", error);
    return fail(toUserMessage(error));
  }
  revalidatePath(`/groups/${id.data}`, "layout");
  revalidatePath("/");
  return { ok: true, data: undefined, message: "Group updated." };
}

export interface FoundUser { id: string; full_name: string; username: string; avatar_url: string | null }

const searchSchema = z.object({ q: z.string().trim().min(2).max(100), groupId: uuidSchema });

export async function searchUsers(q: string, groupId: string): Promise<ActionResult<FoundUser[]>> {
  const parsed = searchSchema.safeParse({ q, groupId });
  if (!parsed.success) return { ok: true, data: [] };
  const { supabase, user } = await authed();
  if (!user) return fail("Please sign in again.");
  const { data, error } = await supabase.rpc("search_users", { p_query: parsed.data.q, p_group_id: parsed.data.groupId });
  if (error) {
    logServerError("searchUsers", error);
    return fail(toUserMessage(error));
  }
  return { ok: true, data: (data ?? []) as FoundUser[] };
}

const memberOp = z.object({ groupId: uuidSchema, userId: uuidSchema });

async function memberRpc(
  fn: "add_group_member" | "remove_group_member", groupId: unknown, userId: unknown, success: string,
): Promise<ActionResult> {
  const p = memberOp.safeParse({ groupId, userId });
  if (!p.success) return fail("That request wasn't valid.");
  const { supabase, user } = await authed();
  if (!user) return fail("Please sign in again.");
  const { error } = await supabase.rpc(fn, { p_group_id: p.data.groupId, p_user_id: p.data.userId });
  if (error) {
    logServerError(fn, error);
    return fail(toUserMessage(error));
  }
  revalidatePath(`/groups/${p.data.groupId}`, "layout");
  revalidatePath("/");
  return { ok: true, data: undefined, message: success };
}

export async function addMember(groupId: unknown, userId: unknown): Promise<ActionResult> {
  return memberRpc("add_group_member", groupId, userId, "Member added.");
}
export async function removeMember(groupId: unknown, userId: unknown): Promise<ActionResult> {
  return memberRpc("remove_group_member", groupId, userId, "Member removed.");
}

export async function setMemberRole(groupId: unknown, userId: unknown, role: unknown): Promise<ActionResult> {
  const p = memberOp.extend({ role: z.enum(["admin", "member"]) }).safeParse({ groupId, userId, role });
  if (!p.success) return fail("That request wasn't valid.");
  const { supabase, user } = await authed();
  if (!user) return fail("Please sign in again.");
  const { error } = await supabase.rpc("set_member_role", { p_group_id: p.data.groupId, p_user_id: p.data.userId, p_role: p.data.role });
  if (error) {
    logServerError("setMemberRole", error);
    return fail(toUserMessage(error));
  }
  revalidatePath(`/groups/${p.data.groupId}`, "layout");
  return { ok: true, data: undefined, message: "Role updated." };
}
