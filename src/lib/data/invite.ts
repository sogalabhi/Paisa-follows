import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logServerError } from "@/lib/errors";
import { GROUP_TYPES } from "@/lib/validation/schemas";

const previewRow = z.object({
  valid: z.boolean(),
  group_name: z.string().nullable(),
  group_type: z.enum(GROUP_TYPES).nullable(),
  member_count: z.number().int().nullable(),
  inviter_first_name: z.string().nullable(),
  already_member: z.boolean().nullable(),
});

export type InvitePreview =
  | { valid: false }
  | { valid: true; groupName: string; groupType: (typeof GROUP_TYPES)[number]; memberCount: number; inviterFirstName: string | null; alreadyMember: boolean };

/** What an invite link shows. An unknown, switched-off or archived link all come back as `{ valid: false }`. */
export async function loadInvitePreview(supabase: SupabaseClient, token: string): Promise<InvitePreview> {
  const { data, error } = await supabase.rpc("preview_group_invite", { p_token: token });
  const parsed = z.array(previewRow).length(1).safeParse(data);
  if (error || !parsed.success) {
    logServerError("invite.preview", error ?? { code: "SHAPE", message: parsed.success ? "no data" : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.code}`).join("; ") });
    throw new Error("invite preview failed");
  }
  const r = parsed.data[0];
  if (!r.valid || r.group_name === null || r.group_type === null || r.member_count === null) return { valid: false };
  return {
    valid: true, groupName: r.group_name, groupType: r.group_type, memberCount: r.member_count,
    inviterFirstName: r.inviter_first_name, alreadyMember: r.already_member === true,
  };
}

const inviteRow = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), enabled: z.boolean() });
export type GroupInvite = z.infer<typeof inviteRow>;

/** The admin's invite (created on first use). Returns null if it can't be loaded. */
export async function loadGroupInvite(supabase: SupabaseClient, groupId: string): Promise<GroupInvite | null> {
  const { data, error } = await supabase.rpc("get_or_create_group_invite", { p_group_id: groupId });
  const parsed = z.array(inviteRow).length(1).safeParse(data);
  if (error || !parsed.success) {
    logServerError("invite.get", error ?? { code: "SHAPE", message: "unexpected shape" });
    return null;
  }
  return parsed.data[0];
}

export function parseInviteRows(data: unknown): GroupInvite | null {
  const parsed = z.array(inviteRow).length(1).safeParse(data);
  return parsed.success ? parsed.data[0] : null;
}
