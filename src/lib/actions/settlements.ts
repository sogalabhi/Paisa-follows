"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { fail, logServerError, toUserMessage, type ActionResult } from "@/lib/errors";
import { settlementInputSchema } from "@/lib/validation/schemas";
import { zodFieldErrors } from "@/lib/validation/util";
import { MAX_AMOUNT_PAISE } from "@/lib/money";

/** Records "A paid B". The database re-validates membership, direction and that A owes at least this much. */
export async function recordSettlement(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = settlementInputSchema.safeParse(input);
  if (!parsed.success) return fail("That payment wasn't valid.", zodFieldErrors(parsed.error));
  const s = parsed.data;
  if (s.amountPaise > MAX_AMOUNT_PAISE) return fail("That amount is too large.");
  if (s.paidBy === s.paidTo) return fail("The payer and the receiver must be different people.");

  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) return fail("Please sign in again.");

  const { data, error } = await supabase.rpc("record_settlement", {
    p_group_id: s.groupId, p_paid_by: s.paidBy, p_paid_to: s.paidTo, p_amount_paise: s.amountPaise,
    p_settled_on: null, p_notes: s.notes ?? null,
  });
  if (error || typeof data !== "string") {
    logServerError("recordSettlement", error);
    return fail(toUserMessage(error));
  }
  revalidatePath(`/groups/${s.groupId}`, "layout");
  revalidatePath("/");
  return { ok: true, data: { id: data }, message: "Settlement recorded." };
}
