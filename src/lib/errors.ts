/**
 * Error mapping (FR-13.2). Raw database / auth errors never reach the user: we map known
 * machine codes to fixed friendly strings and fall back to a generic message.
 */

export const GENERIC_ERROR = "Something went wrong. Please try again.";

const PF_MESSAGES: Record<string, string> = {
  AUTH: "Please sign in again.",
  NOT_ONBOARDED: "Finish setting up your profile first.",
  FORBIDDEN: "Access denied. You don't have permission to do that.",
  NOT_FOUND: "That item was not found. It may have been deleted.",
  ARCHIVED: "This group is archived, so it can't be changed.",
  AMOUNT: "Enter an amount greater than zero.",
  SPLIT_METHOD: "The split doesn't look right. Please review it and try again.",
  SPLIT_SUM: "Invalid split amount: the shares must add up to the total.",
  SPLIT_INVALID: "Invalid split amount. Please review the split.",
  SPLIT_NEGATIVE: "Split amounts can't be negative.",
  PERCENT_TOTAL: "Percentages must add up to exactly 100%.",
  DUPLICATE: "Each person can appear only once in a split.",
  NO_PARTICIPANTS: "Pick at least one person to split with.",
  TOO_MANY: "Too many people in one split.",
  NOT_MEMBER: "Everyone in the expense must be an active group member.",
  PAYER_NOT_MEMBER: "The person who paid must be an active group member.",
  USER_NOT_FOUND: "That person hasn't finished signing up yet.",
  ALREADY_MEMBER: "They're already in this group.",
  BALANCE_NOT_ZERO: "This member has an unsettled balance. Settle up before removing them.",
  LAST_ADMIN: "A group needs at least one admin. Make someone else an admin first.",
  ROLE: "That role isn't valid.",
  FORMER_MEMBER: "This expense involves someone who left the group. Add them back to change it.",
  USERNAME_TAKEN: "That username is taken. Try another.",
  USERNAME_INVALID: "Use 3 to 20 letters, numbers or underscores.",
  PROFILE_INVALID: "Enter your name.",
  PROFILE_SAVE: "We couldn't save your profile. Please try again.",
  PERSONAL: "A personal expense is paid and used by you alone.",
  SAME_PARTY: "The payer and the receiver must be different people.",
  INVITE_INVALID: "This invite link doesn't work anymore. Ask the group admin for a new one.",
  INVITE_LIMIT: "You've joined a lot of groups in the last hour. Please try again a little later.",
  EXCEEDS_OWED: "That's more than the payer currently owes. Refresh and try again.",
};

interface DbErrorLike {
  message?: unknown;
  code?: unknown;
  status?: unknown;
}

/** Map any thrown / returned error to a message that is safe to show. */
export function toUserMessage(error: unknown): string {
  if (!error || typeof error !== "object") return GENERIC_ERROR;
  const e = error as DbErrorLike;
  const message = typeof e.message === "string" ? e.message : "";
  const code = typeof e.code === "string" ? e.code : "";

  const pf = /^PF_([A-Z_]+)/.exec(message);
  if (pf && PF_MESSAGES[pf[1]]) return PF_MESSAGES[pf[1]];

  if (code === "23505") {
    if (message.includes("profiles_username_key")) return "That username is taken. Try another.";
    return "That already exists.";
  }
  if (code === "42501") return "Access denied. You don't have permission to do that.";
  if (code === "23514") return "Some details aren't valid. Please check them and try again.";
  if (code === "22P02") return "Some details aren't valid. Please check them and try again.";
  if (code === "PGRST301" || code === "PGRST303" || code === "PGRST302") return "Your session expired. Please sign in again.";
  if (e.status === 429 || code === "over_request_rate_limit" || code === "over_email_send_rate_limit") {
    return "Too many attempts. Please wait a minute and try again.";
  }
  return GENERIC_ERROR;
}

/** Auth-specific messages are deliberately vague (no account enumeration, no provider details). */
export function toAuthMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const e = error as DbErrorLike;
    if (e.status === 429 || e.code === "over_email_send_rate_limit" || e.code === "over_request_rate_limit") {
      return "Too many attempts. Please wait a minute and try again.";
    }
    if (e.code === "otp_expired" || e.code === "invalid_credentials" || e.code === "validation_failed") {
      return "That link didn't work. Request a new one.";
    }
  }
  return "We couldn't sign you in. Please try again.";
}

/** Log server-side with only non-sensitive fields (never the raw message, which may echo row data). */
export function logServerError(context: string, error: unknown): void {
  const e = (error && typeof error === "object" ? error : {}) as DbErrorLike;
  const pf = typeof e.message === "string" ? /^PF_[A-Z_]+/.exec(e.message)?.[0] : undefined;
  // Server-side log only (Vercel logs). Postgres P0001/23xxx messages can echo row values, so they stay hidden.
  // Schema/API errors (PostgREST PGRST*, SQL class 42 such as a missing function or column) and response-shape
  // errors carry no user data and are exactly what's needed to debug production, so their text is kept.
  const ex = e as DbErrorLike & { details?: unknown; hint?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const safeText = code.startsWith("PGRST") || code.startsWith("42") || code === "SHAPE";
  const clip = (v: unknown) => (safeText && typeof v === "string" ? v.slice(0, 300) : undefined);
  console.error(`[${context}]`, {
    code: e.code ?? null, pf: pf ?? null, name: (error as Error)?.name ?? null,
    message: clip(e.message), details: clip(ex.details), hint: clip(ex.hint),
  });
}

export type FieldErrors = Record<string, string>;
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; message: string; fieldErrors?: FieldErrors };

export function fail(message: string, fieldErrors?: FieldErrors): { ok: false; message: string; fieldErrors?: FieldErrors } {
  return { ok: false, message, fieldErrors };
}
