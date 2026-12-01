"use client";
import { useRef, useState, useTransition } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { env } from "@/lib/env";
import { inviteShareText, invitePath, whatsappShareUrl } from "@/lib/invite";
import { resetInviteLink, setInviteEnabled } from "@/lib/actions/invites";
import { cn } from "@/lib/cn";

/** Group settings, admins only: the shareable link, copy / share, on-off switch and reset. */
export function InviteLink({
  groupId, groupName, initial,
}: { groupId: string; groupName: string; initial: { token: string; enabled: boolean } }) {
  const { toast } = useToast();
  const [invite, setInvite] = useState(initial);
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<"toggle" | "reset" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(0);

  const url = `${env.NEXT_PUBLIC_SITE_URL}${invitePath(invite.token)}`;
  const off = !invite.enabled;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      toast("Couldn't copy. Select the link and copy it yourself.", "error");
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: groupName, text: inviteShareText(groupName), url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return; // they closed the share sheet
        // anything else: fall through to WhatsApp
      }
    }
    window.open(whatsappShareUrl(groupName, url), "_blank", "noopener,noreferrer");
  }

  function toggle() {
    setWhich("toggle");
    start(async () => {
      const res = await setInviteEnabled(groupId, !invite.enabled);
      setWhich(null);
      if (!res.ok) return toast(res.message, "error");
      setInvite(res.data);
      toast(res.message ?? "Saved.");
    });
  }

  function reset() {
    setWhich("reset");
    start(async () => {
      const res = await resetInviteLink(groupId);
      setWhich(null);
      setConfirm(false);
      if (!res.ok) return toast(res.message, "error");
      setInvite(res.data);
      setCopied(false);
      toast(res.message ?? "Link reset.");
    });
  }

  return (
    <div>
      <p className="text-sm text-muted">Anyone with this link can join the group after signing in. Share it only with people you trust.</p>
      <label htmlFor="invite-url" className="sr-only">Invite link</label>
      <input
        id="invite-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()}
        className={cn("mt-3 h-11 w-full truncate rounded-md border border-border bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-text", off && "text-muted line-through")}
      />
      <div className="mt-3 flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={copy} disabled={off}>
          {copied ? <><Check size={16} aria-hidden /> Copied</> : <><Copy size={16} aria-hidden /> Copy</>}
        </Button>
        <Button className="flex-1" onClick={share} disabled={off}><Share2 size={16} aria-hidden /> Share</Button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{copied ? "Link copied" : ""}</p>

      <div className="mt-4 flex items-center justify-between gap-3 border-y border-border py-3">
        <div className="min-w-0">
          <p id="invite-switch-label" className="font-semibold">{invite.enabled ? "Link is on" : "Link is off"}</p>
          <p className="text-sm text-muted">{invite.enabled ? "People with the link can join." : "Nobody can join with it until you turn it on."}</p>
        </div>
        <button
          type="button" role="switch" aria-checked={invite.enabled} aria-labelledby="invite-switch-label"
          onClick={toggle} disabled={pending}
          className={cn(
            "relative h-7 w-12 shrink-0 rounded-full border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text disabled:opacity-50",
            invite.enabled ? "border-text bg-text" : "border-border bg-surface-alt",
          )}
        >
          <span aria-hidden className={cn("absolute top-0.5 h-5.5 w-5.5 rounded-full transition-all duration-150", invite.enabled ? "left-[22px] bg-bg" : "left-0.5 bg-muted")} />
          {which === "toggle" ? <span className="sr-only">Saving…</span> : null}
        </button>
      </div>

      <div className="mt-3">
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setConfirm(true)} disabled={pending}>Reset link</Button>
      </div>

      <Sheet open={confirm} onOpenChange={setConfirm} title="Reset invite link?"
        description="Anyone with the old link won't be able to join. People already in the group stay.">
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={() => setConfirm(false)} disabled={which === "reset"}>Cancel</Button>
          <Button variant="danger" className="flex-1" onClick={reset} loading={which === "reset"} loadingLabel="Resetting…">Reset link</Button>
        </div>
      </Sheet>
    </div>
  );
}
