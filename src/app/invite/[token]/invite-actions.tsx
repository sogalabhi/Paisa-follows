"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { clearInviteCookie, joinViaInvite } from "@/lib/actions/invites";

/** Join (or, when already a member, open) the group. Joining is a POST server action, never a GET. */
export function InviteActions({ token, groupName, mode }: { token: string; groupName: string; mode: "join" | "open" }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"join" | "decline" | null>(null);

  function go() {
    setBusy("join");
    start(async () => {
      const res = await joinViaInvite(token);
      if (!res.ok) {
        setBusy(null);
        toast(res.message, "error");
        router.refresh(); // the link may have just been reset or switched off: show the real state
        return;
      }
      if (mode === "join") toast(`You joined ${groupName}`);
      router.replace(`/groups/${res.data.groupId}`);
    });
  }

  function decline() {
    setBusy("decline");
    start(async () => {
      await clearInviteCookie();
      router.replace("/");
    });
  }

  const open = mode === "open";
  return (
    <div className="mt-8 space-y-3">
      <Button className="w-full" onClick={go} disabled={pending && busy !== "join"} loading={busy === "join"} loadingLabel={open ? "Opening…" : "Joining…"}>
        {open ? "Open group" : "Join group"}
      </Button>
      {open ? null : (
        <Button variant="secondary" className="w-full" onClick={decline} disabled={busy === "join"} loading={busy === "decline"} loadingLabel="One moment…">
          Not now
        </Button>
      )}
    </div>
  );
}

/** Rendered on a dead link: drops the remembered invite so it doesn't send them back here. */
export function ForgetInvite() {
  useEffect(() => {
    void clearInviteCookie();
  }, []);
  return null;
}
