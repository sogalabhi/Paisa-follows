import type { SplitMethod } from "@/lib/money";
import type { ExpenseCategory } from "@/lib/validation/schemas";

// Shared by server pages and the client ExpenseForm. Must NOT live in a "use client" module:
// server components can't call functions exported from one.
export interface FormMember { userId: string; name: string }
export interface ExpenseFormInitial {
  description: string; amount: string; paidBy: string; category: ExpenseCategory; date: string; notes: string;
  method: SplitMethod; personal: boolean; selected: Record<string, string>; // userId -> raw input value ("" for equal)
}

export function initialFor(members: FormMember[], currentUserId: string, today: string): ExpenseFormInitial {
  return {
    description: "", amount: "", paidBy: currentUserId, category: "food", date: today, notes: "", method: "equal", personal: false,
    selected: Object.fromEntries(members.map((m) => [m.userId, ""])),
  };
}
