"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { fail, logServerError, toUserMessage, type ActionResult } from "@/lib/errors";
import { profileSchema } from "@/lib/validation/schemas";
import { zodFieldErrors } from "@/lib/validation/util";

export async function saveProfile(input: unknown): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const { fullName, username, upiId, phone } = parsed.data;

  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) return fail("Please sign in again.");

  // One transaction in the database: creates the profile row if it is missing, then the payment details.
  const { error } = await supabase.rpc("save_my_profile", {
    p_full_name: fullName, p_username: username, p_upi_id: upiId ?? null, p_phone: phone ?? null,
  });
  if (error) {
    logServerError("saveProfile", error);
    const msg = toUserMessage(error);
    const isUsername = /^PF_USERNAME_/.test(typeof error.message === "string" ? error.message : "");
    return fail(msg, isUsername ? { username: msg } : undefined);
  }
  revalidatePath("/", "layout");
  return { ok: true, data: undefined, message: "Profile saved." };
}
