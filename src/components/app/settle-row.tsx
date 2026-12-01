"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { recordSettlement } from "@/lib/actions/settlements";
import { buildUpiLink, formatPaise } from "@/lib/money";
import { cn } from "@/lib/cn";

export interface SettleRowProps {
  groupId: string; groupName: string;
  fromId: string; toId: string; fromName: string; toName: string;
  amountPaise: number;
  viewerIsPayer: boolean; viewerIsPayee: boolean;
  canMark: boolean;
  payeeUpi: string | null;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function SettleRow(p: SettleRowProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const sentence = p.viewerIsPayer ? `You pay ${p.toName}` : p.viewerIsPayee ? `${p.fromName} pays you` : `${p.fromName} pays ${p.toName}`;
  const upiLink = p.viewerIsPayer && p.payeeUpi
    ? buildUpiLink({ upiId: p.payeeUpi, payeeName: p.toName, amountPaise: p.amountPaise, note: `Paisa Follows: ${p.groupName}` })
    : null;

  return (
    <li className="py-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate">{sentence}</p>
        <Money paise={p.amountPaise} tone={p.viewerIsPayer ? "owe" : p.viewerIsPayee ? "owed" : "neutral"} className="text-xl" />
      </div>

      {p.viewerIsPayer ? (
        p.payeeUpi ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="money rounded-sm border border-border bg-surface-alt px-2 py-1 text-sm">{p.payeeUpi}</span>
            <Button size="sm" variant="secondary" className="min-w-24" onClick={async () => {
              const ok = await copyText(p.payeeUpi as string);
              if (ok) { setCopied(true); toast("UPI ID copied."); window.setTimeout(() => setCopied(false), 2000); }
              else toast("Couldn't copy. Select the UPI ID and copy it manually.", "error");
            }}>
              {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copied ? "Copied" : "Copy"}
            </Button>
            {upiLink ? <a href={upiLink} className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>Pay via UPI</a> : null}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">{p.toName} hasn&apos;t added a UPI ID yet. Ask them for it, or pay another way.</p>
        )
      ) : null}
      {p.viewerIsPayer && upiLink ? <p className="mt-2 text-xs text-muted">&ldquo;Pay via UPI&rdquo; opens your UPI app on a phone. Come back and tap Mark as paid once it goes through.</p> : null}

      {p.canMark ? (
        <div className="mt-3">
          <Button size="sm" onClick={() => setOpen(true)}>Mark as paid</Button>
          <Sheet open={open} onOpenChange={setOpen} title="Mark as paid?"
            description={`This records that ${p.fromName === "You" ? "you" : p.fromName} paid ${p.toName} ${formatPaise(p.amountPaise)}. It updates everyone's balances.`}>
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)}>Cancel</Button>
              <Button className="flex-1" loading={pending} loadingLabel="Recording…" onClick={() => start(async () => {
                const res = await recordSettlement({ groupId: p.groupId, paidBy: p.fromId, paidTo: p.toId, amountPaise: p.amountPaise });
                if (!res.ok) toast(res.message, "error");
                else { toast(res.message ?? "Recorded."); router.refresh(); }
                setOpen(false);
              })}>Mark as paid</Button>
            </div>
          </Sheet>
        </div>
      ) : null}
    </li>
  );
}
