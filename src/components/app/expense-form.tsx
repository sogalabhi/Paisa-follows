"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Money } from "@/components/ui/money";
import { useToast } from "@/components/ui/toast";
import { saveExpense } from "@/lib/actions/expenses";
import { buildExpenseSplits } from "@/lib/expenses/build";
import {
  bpToPercentString, parsePercentToBp, parseRupees, paiseToInput, splitEqual, type SplitMethod,
} from "@/lib/money";
import {
  CATEGORY_LABELS, EXPENSE_CATEGORIES, SPLIT_METHODS, SPLIT_METHOD_LABELS, expenseInputSchema,
  type ExpenseCategory,
} from "@/lib/validation/schemas";
import { cn } from "@/lib/cn";

import type { ExpenseFormInitial, FormMember } from "@/lib/expenses/form-initial";
export type { ExpenseFormInitial, FormMember } from "@/lib/expenses/form-initial";
interface Scalars { description: string; amount: string; paidBy: string; category: ExpenseCategory; date: string; notes: string }

function evenDefaults(method: SplitMethod, ids: string[], amount: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (method === "equal") ids.forEach((i) => (out[i] = ""));
  else if (method === "shares") ids.forEach((i) => (out[i] = "1"));
  else if (method === "percentage") {
    const n = ids.length || 1;
    const base = Math.floor(10000 / n);
    const extra = 10000 - base * n;
    ids.forEach((id, i) => (out[id] = bpToPercentString(base + (i < extra ? 1 : 0))));
  } else {
    const amt = parseRupees(amount);
    const eq = amt.ok && amt.paise > 0 && ids.length ? splitEqual(amt.paise, ids) : null;
    ids.forEach((id, i) => (out[id] = eq && eq.ok ? paiseToInput(eq.splits[i].amountPaise) : ""));
  }
  return out;
}

export function ExpenseForm({
  groupId, expenseId, members, currentUserId, initial,
}: { groupId: string; expenseId?: string; members: FormMember[]; currentUserId: string; initial: ExpenseFormInitial }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [personal, setPersonal] = useState(initial.personal);
  const [method, setMethod] = useState<SplitMethod>(initial.method);
  const [selected, setSelected] = useState<Record<string, string>>(initial.selected);
  const [showNotes, setShowNotes] = useState(initial.notes !== "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const { register, handleSubmit, watch } = useForm<Scalars>({
    defaultValues: { description: initial.description, amount: initial.amount, paidBy: initial.paidBy, category: initial.category, date: initial.date, notes: initial.notes },
  });
  const amount = watch("amount");

  // members in display order; selected participants keep that order (deterministic remainder placement)
  const participants = members.filter((m) => m.userId in selected).map((m) => ({ userId: m.userId, value: selected[m.userId] }));
  const preview = useMemo(() => buildExpenseSplits({ amount, method, participants }), [amount, method, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const amountByUser = new Map(preview.ok ? preview.splits.map((s) => [s.userId, s.amountPaise]) : []);
  const amountTyped = amount.trim() !== "";

  function changeMethod(m: SplitMethod) {
    setMethod(m);
    setSelected(evenDefaults(m, participants.map((p) => p.userId), amount));
  }
  function toggle(id: string) {
    setSelected((s) => {
      const next = { ...s };
      if (id in next) delete next[id];
      else next[id] = method === "shares" ? "1" : "";
      return next;
    });
  }

  // running total hint for percentage / custom
  let hint = "";
  if (method === "percentage") {
    let bp = 0;
    for (const p of participants) { const r = parsePercentToBp(p.value); if (r.ok) bp += r.bp; }
    hint = `Total ${bpToPercentString(bp)}% of 100%`;
  } else if (method === "custom") {
    const total = parseRupees(amount);
    let sum = 0;
    for (const p of participants) { const r = parseRupees(p.value); if (r.ok) sum += r.paise; }
    if (total.ok) {
      const left = total.paise - sum;
      hint = left === 0 ? "All assigned" : left > 0 ? `${paiseToInput(left)} left to assign` : `${paiseToInput(-left)} over the total`;
    }
  }

  const onSubmit = (v: Scalars) => {
    // "Just me": payer and the only participant are the current user (the server enforces this again).
    const input = personal
      ? { groupId, expenseId, personal: true, ...v, paidBy: currentUserId, method: "equal" as const, participants: [{ userId: currentUserId }] }
      : { groupId, expenseId, personal: false, ...v, method, participants };
    const parsed = expenseInputSchema.safeParse(input);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ||= i.message;
      setFieldErrors(errs);
      return;
    }
    if (!personal && !preview.ok) {
      setFieldErrors({ [preview.field]: preview.message });
      return;
    }
    setFieldErrors({});
    setFormError(undefined);
    start(async () => {
      const res = await saveExpense(input);
      if (!res.ok) {
        setFormError(res.message);
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        toast(res.message, "error");
        return;
      }
      toast(res.message ?? "Saved.");
      router.push(`/groups/${groupId}`);
      router.refresh();
    });
  };

  const inputLabel = method === "percentage" ? "%" : method === "shares" ? "shares" : method === "custom" ? "₹" : "";
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div>
        <div role="radiogroup" aria-label="Who is this expense for" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border">
          {([[false, "Split with group"], [true, "Just me"]] as const).map(([value, label]) => (
            <button key={label} type="button" role="radio" aria-checked={personal === value} onClick={() => setPersonal(value)}
              className={cn("h-10 px-2 text-sm", personal === value ? "bg-text text-bg" : "bg-surface text-text hover:bg-surface-alt")}>
              {label}
            </button>
          ))}
        </div>
        {personal ? (
          <p className="mt-2 text-sm text-muted">Only you can see this. It counts toward your trip spend and doesn&apos;t change anyone&apos;s balance.</p>
        ) : null}
      </div>
      <Field label="Amount (₹)" htmlFor="amount" error={fieldErrors.amount}>
        <Input id="amount" inputMode="decimal" autoComplete="off" autoFocus={!expenseId} placeholder="0.00"
          className="money h-14 text-2xl" {...register("amount")} aria-invalid={!!fieldErrors.amount} />
      </Field>
      <Field label="What was it for?" htmlFor="description" error={fieldErrors.description}>
        <Input id="description" autoComplete="off" placeholder="Dinner at the beach shack" {...register("description")} aria-invalid={!!fieldErrors.description} />
      </Field>
      <div className={cn("grid gap-3", personal ? "grid-cols-1" : "grid-cols-2")}>
        {personal ? null : (
          <Field label="Paid by" htmlFor="paidBy" error={fieldErrors.paidBy}>
            <Select id="paidBy" {...register("paidBy")}>
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.userId === currentUserId ? "You" : m.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Date" htmlFor="date" error={fieldErrors.date}>
          <Input id="date" type="date" {...register("date")} />
        </Field>
      </div>
      <Field label="Category" htmlFor="category">
        <Select id="category" {...register("category")}>
          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
        </Select>
      </Field>

      {personal ? null : <fieldset className="border-t border-border pt-5">
        <legend className="mb-2 text-sm font-semibold">Split</legend>
        <div role="radiogroup" aria-label="Split method" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-4">
          {SPLIT_METHODS.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => changeMethod(m)}
              className={cn("h-10 px-2 text-sm", method === m ? "bg-text text-bg" : "bg-surface text-text hover:bg-surface-alt")}>
              {SPLIT_METHOD_LABELS[m]}
            </button>
          ))}
        </div>

        <ul className="mt-3 divide-y divide-border border-y border-border">
          {members.map((m) => {
            const on = m.userId in selected;
            const cents = amountByUser.get(m.userId);
            return (
              <li key={m.userId} className="flex items-center gap-3 py-2.5">
                <input id={`p-${m.userId}`} type="checkbox" checked={on} onChange={() => toggle(m.userId)} className="h-5 w-5 accent-[#1c1c1a]" />
                <label htmlFor={`p-${m.userId}`} className={cn("min-w-0 flex-1 truncate", !on && "text-muted")}>
                  {m.userId === currentUserId ? "You" : m.name}
                </label>
                {on && method !== "equal" ? (
                  <span className="flex items-center gap-1">
                    <Input aria-label={`${m.name} ${method === "percentage" ? "percent" : method === "shares" ? "shares" : "amount"}`}
                      inputMode="decimal" value={selected[m.userId]} className="money h-9 w-24 text-right text-sm"
                      onChange={(e) => setSelected((s) => ({ ...s, [m.userId]: e.target.value }))} />
                    <span className="w-9 text-xs text-muted">{inputLabel}</span>
                  </span>
                ) : null}
                <span className="w-24 text-right text-sm">
                  {on && cents !== undefined ? <Money paise={cents} /> : <span className="text-muted">{on ? "" : "Not included"}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex items-center justify-between text-sm">
          <span className={cn(hint && (hint.includes("over") || (method === "percentage" && !hint.includes("100% of"))) ? "text-owe" : "text-muted")}>{hint}</span>
          {method === "percentage" || method === "custom" ? (
            <button type="button" className="underline" onClick={() => setSelected(evenDefaults(method, participants.map((p) => p.userId), amount))}>Split evenly</button>
          ) : null}
        </div>
        {fieldErrors.participants || (amountTyped && !preview.ok && preview.field === "participants") ? (
          <p role="alert" className="mt-2 text-sm text-owe">{fieldErrors.participants ?? (!preview.ok ? preview.message : "")}</p>
        ) : null}
      </fieldset>}

      {showNotes ? (
        <Field label="Notes (optional)" htmlFor="notes" error={fieldErrors.notes}>
          <Textarea id="notes" rows={2} {...register("notes")} />
        </Field>
      ) : (
        <button type="button" className="text-sm underline" onClick={() => setShowNotes(true)}>Add a note</button>
      )}

      {formError ? <p role="alert" className="text-sm text-owe">{formError}</p> : null}
      <Button type="submit" className="w-full" loading={pending} loadingLabel={expenseId ? "Saving…" : "Adding…"}>{expenseId ? "Save changes" : "Add expense"}</Button>
    </form>
  );
}
