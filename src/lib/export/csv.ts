/**
 * CSV builder for expense export. Pure functions, no I/O.
 *  - amounts are rupees with exactly 2 decimals, built from integer paise (no floats)
 *  - cells that could be read as a spreadsheet formula get a leading apostrophe (CSV injection guard)
 *  - RFC 4180 quoting, CRLF line endings, UTF-8 BOM so Excel shows the rupee sign and Indian names correctly
 */
import { paiseToInput } from "@/lib/money";
import { CATEGORY_LABELS, STORED_SPLIT_LABELS, type ExpenseCategory, type StoredSplitMethod } from "@/lib/validation/schemas";

export const CSV_BOM = "﻿";
const FORMULA_START = /^[=+\-@\t\r]/;

/** One cell, escaped. Never returns something a spreadsheet would evaluate. */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvLine(cells: (string | number | null | undefined)[]): string {
  return cells.map(csvCell).join(",");
}

/** Integer paise -> "1234.50" (always 2 decimals, no grouping, so Excel reads it as a number). */
export function rupees2(paise: number): string {
  const s = paiseToInput(paise); // "1234" or "1234.5" or "1234.56"
  const [whole, frac = ""] = s.split(".");
  return `${whole}.${frac.padEnd(2, "0")}`;
}

export interface CsvExpense {
  description: string;
  expense_date: string;
  category: string;
  amount_paise: number;
  paid_by: string;
  split_method: string;
  is_personal: boolean;
  splits: { user_id: string; amount_paise: number }[];
}
export interface CsvPerson { userId: string; name: string; username: string }

/**
 * Header names for the per-person share columns. Two people with the same name are told apart by
 * username, so a column is never ambiguous.
 */
export function shareHeaders(people: CsvPerson[]): string[] {
  const count = new Map<string, number>();
  for (const p of people) count.set(p.name, (count.get(p.name) ?? 0) + 1);
  return people.map((p) => `Share: ${(count.get(p.name) ?? 0) > 1 ? `${p.name} (@${p.username})` : p.name}`);
}

export function buildExpensesCsv(expenses: CsvExpense[], people: CsvPerson[]): string {
  const nameOf = new Map(people.map((p) => [p.userId, p.name]));
  const name = (id: string) => nameOf.get(id) ?? "Unknown";
  // only people who appear in at least one exported expense get a share column
  const used = new Set<string>();
  for (const e of expenses) {
    used.add(e.paid_by);
    for (const s of e.splits) used.add(s.user_id);
  }
  const columns = people.filter((p) => used.has(p.userId));
  const header = ["Description", "Date", "Category", "Total amount (INR)", "Paid by", "Participants", ...shareHeaders(columns), "Split method", "Personal"];
  const lines = [csvLine(header)];
  for (const e of expenses) {
    const byUser = new Map(e.splits.map((s) => [s.user_id, s.amount_paise]));
    lines.push(csvLine([
      e.description,
      e.expense_date,
      CATEGORY_LABELS[e.category as ExpenseCategory] ?? "Others",
      rupees2(e.amount_paise),
      name(e.paid_by),
      e.splits.map((s) => name(s.user_id)).join("; "),
      ...columns.map((p) => (byUser.has(p.userId) ? rupees2(byUser.get(p.userId) as number) : "")),
      STORED_SPLIT_LABELS[e.split_method as StoredSplitMethod] ?? e.split_method,
      e.is_personal ? "Yes" : "No",
    ]));
  }
  return CSV_BOM + lines.join("\r\n") + "\r\n";
}

/** ASCII-only, filesystem-safe file name; the group name is user input. */
export function exportFileName(groupName: string, today: string): string {
  const slug = groupName.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "group";
  return `paisa-follows-${slug}-${today}.csv`;
}
