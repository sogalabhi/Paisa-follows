import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireOnboarded } from "@/lib/auth";
import { loadGroup } from "@/lib/data/group";
import { uuidSchema } from "@/lib/validation/schemas";
import { simplifyDebts, type Transfer } from "@/lib/money";
import { BackLink } from "@/components/ui/page-header";
import { SettleRow } from "@/components/app/settle-row";
import { logServerError } from "@/lib/errors";

export const metadata: Metadata = { title: "Settle up" };

export default async function SettlePage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  if (!uuidSchema.safeParse(groupId).success) notFound();
  const { supabase, user } = await requireOnboarded();
  const bundle = await loadGroup(supabase, groupId, user.id);
  if (!bundle) notFound();

  let transfers: Transfer[] = [];
  let broken = false;
  try {
    transfers = simplifyDebts(bundle.members.map((m) => ({ userId: m.userId, net: m.net })));
  } catch (e) {
    broken = true;
    logServerError("settle.simplify", e);
  }
  // transfers that involve the viewer come first
  transfers.sort((a, b) => Number(b.from === user.id || b.to === user.id) - Number(a.from === user.id || a.to === user.id));
  const byId = new Map(bundle.members.map((m) => [m.userId, m]));
  const nm = (id: string) => (id === user.id ? "You" : (byId.get(id)?.fullName ?? "Someone"));

  return (
    <div className="max-w-md">
      <BackLink href={`/groups/${groupId}`} label={bundle.group.name} />
      <h1 className="mb-1 mt-2 text-2xl font-semibold">Settle up</h1>
      <p className="mb-5 text-sm text-muted">
        The fewest payments that clear everyone&apos;s balance. These are suggestions. Pay through your UPI app, then mark it as paid here.
      </p>
      {broken ? (
        <p role="alert" className="text-owe">We couldn&apos;t work out the suggestions. Please refresh.</p>
      ) : transfers.length === 0 ? (
        <div className="border-y border-border py-8">
          <p className="text-lg">Everyone is settled up.</p>
          <p className="mt-1 text-sm text-muted">New expenses will show payment suggestions here.</p>
        </div>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {transfers.map((t) => (
            <SettleRow
              key={`${t.from}-${t.to}`}
              groupId={groupId} groupName={bundle.group.name}
              fromId={t.from} toId={t.to} fromName={nm(t.from)} toName={nm(t.to)} amountPaise={t.amountPaise}
              viewerIsPayer={t.from === user.id} viewerIsPayee={t.to === user.id}
              canMark={bundle.group.status === "active" && (t.from === user.id || t.to === user.id || bundle.viewerIsAdmin)}
              payeeUpi={t.from === user.id ? (byId.get(t.to)?.upiId ?? null) : null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
