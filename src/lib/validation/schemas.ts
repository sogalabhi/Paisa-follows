/** Zod schemas shared by client forms and server actions. */
import { z } from "zod";
import { USERNAME_RE, isValidUpiId, normalizeIndianPhone, normalizeUsername } from "./identity";

const emptyToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const uuidSchema = z.uuid({ message: "Invalid id" });

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email({ message: "Enter a valid email address." }));
export const otpSchema = z.string().trim().regex(/^\d{6,10}$/, "Enter the code from your email.");

export const usernameSchema = z
  .string()
  .transform(normalizeUsername)
  .pipe(z.string().regex(USERNAME_RE, "Use 3 to 20 letters, numbers or underscores."));

export const upiSchema = z.preprocess(
  emptyToUndef,
  z.string().trim().refine(isValidUpiId, "Enter a UPI ID like name@bank.").optional(),
);

export const phoneSchema = z.preprocess(
  emptyToUndef,
  z
    .string()
    .trim()
    .refine((v) => normalizeIndianPhone(v) !== null, "Enter a 10-digit Indian mobile number.")
    .transform((v) => normalizeIndianPhone(v) as string)
    .optional(),
);

export const profileSchema = z.object({
  fullName: z.string().trim().min(1, "Enter your name.").max(80, "Keep it under 80 characters."),
  username: usernameSchema,
  upiId: upiSchema,
  phone: phoneSchema,
});
export type ProfileInput = z.input<typeof profileSchema>;
export type ProfileOutput = z.output<typeof profileSchema>;

export const GROUP_TYPES = ["trip", "home", "friends", "event", "other"] as const;
export type GroupType = (typeof GROUP_TYPES)[number];
export const GROUP_TYPE_LABELS: Record<GroupType, string> = {
  trip: "Trip", home: "Home / Roommates", friends: "Friends", event: "Event", other: "Other",
};

const dateStr = z.preprocess(emptyToUndef, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").optional());

export const groupSchema = z
  .object({
    name: z.string().trim().min(1, "Give the group a name.").max(80, "Keep it under 80 characters."),
    description: z.preprocess(emptyToUndef, z.string().trim().max(500, "Keep it under 500 characters.").optional()),
    groupType: z.enum(GROUP_TYPES),
    startDate: dateStr,
    endDate: dateStr,
    photosAlbumUrl: z.preprocess(
      emptyToUndef,
      z.string().trim().max(2048).regex(/^https?:\/\/\S+$/i, "Enter a link starting with https://").optional(),
    ),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    path: ["endDate"],
    message: "End date can't be before the start date.",
  });
export type GroupInput = z.input<typeof groupSchema>;
export type GroupOutput = z.output<typeof groupSchema>;

export const EXPENSE_CATEGORIES = ["food", "transport", "stay", "shopping", "activities", "others"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  food: "Food", transport: "Transport", stay: "Stay", shopping: "Shopping", activities: "Activities", others: "Others",
};
export const SPLIT_METHODS = ["equal", "percentage", "shares", "custom"] as const;
export const SPLIT_METHOD_LABELS = {
  equal: "Equally", percentage: "By percentage", shares: "By shares", custom: "Exact amounts",
} as const;

/** Stored split_method values: the four shared methods plus 'personal' (a private, unsplit expense). */
export type StoredSplitMethod = (typeof SPLIT_METHODS)[number] | "personal";
export const STORED_SPLIT_LABELS: Record<StoredSplitMethod, string> = { ...SPLIT_METHOD_LABELS, personal: "Personal" };

export const expenseInputSchema = z.object({
  groupId: uuidSchema,
  expenseId: uuidSchema.optional(),
  /** "Just me": no split. The server forces payer and participant to the signed-in user. */
  personal: z.boolean().optional(),
  description: z.string().trim().min(1, "Describe what it was for.").max(200, "Keep it under 200 characters."),
  amount: z.string(), // parsed strictly by parseRupees, never as a float
  paidBy: uuidSchema,
  category: z.enum(EXPENSE_CATEGORIES),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date."),
  notes: z.preprocess(emptyToUndef, z.string().trim().max(1000, "Keep notes under 1000 characters.").optional()),
  method: z.enum(SPLIT_METHODS),
  /** Selected participants in display order; `value` is the raw text of the per-person input. */
  participants: z.array(z.object({ userId: uuidSchema, value: z.string().optional() })).min(1, "Pick at least one person.").max(100),
});
export type ExpenseInput = z.input<typeof expenseInputSchema>;

export const settlementInputSchema = z.object({
  groupId: uuidSchema,
  paidBy: uuidSchema,
  paidTo: uuidSchema,
  amountPaise: z.number().int().positive(),
  notes: z.preprocess(emptyToUndef, z.string().trim().max(500).optional()),
});
export type SettlementInput = z.input<typeof settlementInputSchema>;
