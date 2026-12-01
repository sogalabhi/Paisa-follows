"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { deleteExpense } from "@/lib/actions/expenses";

export function DeleteExpense({ groupId, expenseId, description }: { groupId: string; expenseId: string; description: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Button size="sm" variant="danger" onClick={() => setOpen(true)}>Delete</Button>
      <Sheet open={open} onOpenChange={setOpen} title="Delete this expense?"
        description={`"${description}" will be removed and everyone's balances will update.`}>
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)}>Keep it</Button>
          <Button variant="danger" className="flex-1" loading={pending} loadingLabel="Deleting…"
            onClick={() => start(async () => {
              const res = await deleteExpense(groupId, expenseId);
              if (!res.ok) toast(res.message, "error");
              else { toast(res.message ?? "Deleted."); router.refresh(); }
              setOpen(false);
            })}>
            Delete
          </Button>
        </div>
      </Sheet>
    </>
  );
}
