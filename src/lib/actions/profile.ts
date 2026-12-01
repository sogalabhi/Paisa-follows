"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail, logServerError, toUserMessage, type ActionResult } from "@/lib/errors";
import { profileSchema } from "@/lib/validation/schemas";
import { zodFieldErrors } from "@/lib/validation/util";

export async function saveProfile(input: unknown): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const { fullName, username, upiId, phone } = parsed.data;

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return fail("Please sign in again.");
  const uid = data.user.id;

  const { error } = await supabase.from("profiles").update({ full_name: fullName, username }).eq("id", uid);
  if (error) {
    logServerError("saveProfile.profile", error);
    const msg = toUserMessage(error);
    return fail(msg, msg.includes("username") ? { username: msg } : undefined);
  }

  if (upiId || phone) {
    const { error: e2 } = await supabase
      .from("profile_payment_details")
      .upsert({ user_id: uid, upi_id: upiId ?? null, phone: phone ?? null }, { onConflict: "user_id" });
    if (e2) {
      logServerError("saveProfile.payment", e2);
      return fail(toUserMessage(e2));
    }
  } else {
    const { error: e3 } = await supabase.from("profile_payment_details").delete().eq("user_id", uid);
    if (e3) {
      logServerError("saveProfile.payment.delete", e3);
      return fail(toUserMessage(e3));
    }
  }
  revalidatePath("/", "layout");
  return { ok: true, data: undefined, message: "Profile saved." };
}
