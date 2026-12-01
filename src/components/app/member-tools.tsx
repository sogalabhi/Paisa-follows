"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Avatar } from "@/components/ui/avatar";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { addMember, removeMember, searchUsers, setMemberRole, type FoundUser } from "@/lib/actions/groups";
import { Money } from "@/components/ui/money";
import { Spinner } from "@/components/ui/spinner";

export function AddMember({ groupId }: { groupId: string }) {
  const { toast } = useToast();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<FoundUser[]>([]);
  const [searched, setSearched] = useState(false);
  const [pending, start] = useTransition();
  const [addingId, setAddingId] = useState<string | null>(null);
  const [settled, setSettled] = useState("");
  const seq = useRef(0);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      seq.current++;
      return;
    }
    const mine = ++seq.current;
    const t = window.setTimeout(async () => {
      const res = await searchUsers(query, groupId);
      if (mine !== seq.current) return; // a newer search superseded this one
      setSettled(query);
      if (!res.ok) return toast(res.message, "error");
      setResults(res.data);
      setSearched(true);
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, groupId, toast]);

  const searching = q.trim().length >= 2 && settled !== q.trim();
  const visible = q.trim().length >= 2 ? results : [];
  const showEmpty = q.trim().length >= 2 && searched && results.length === 0;

  function add(u: FoundUser) {
    setAddingId(u.id);
    start(async () => {
      const res = await addMember(groupId, u.id);
      setAddingId(null);
      if (!res.ok) return toast(res.message, "error");
      toast(`${u.full_name} added.`);
      setResults((r) => r.filter((x) => x.id !== u.id));
    });
  }

  return (
    <div>
      <label htmlFor="member-search" className="mb-1.5 block text-sm font-semibold">Add someone</label>
      <Input id="member-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, username, or exact email" autoComplete="off" />
      <p className="mt-1 flex h-5 items-center gap-2 text-sm text-muted">
        {searching ? <><Spinner className="h-3.5 w-3.5" /> Searching…</> : "They need to have signed up for Paisa Follows first."}
      </p>
      <ul className="mt-2 divide-y divide-border border-y border-border" aria-live="polite">
        {visible.map((u) => (
          <li key={u.id} className="flex items-center gap-3 py-2.5">
            <Avatar name={u.full_name} url={u.avatar_url} />
            <div className="min-w-0 flex-1">
              <p className="truncate">{u.full_name}</p>
              <p className="truncate text-sm text-muted">@{u.username}</p>
            </div>
            <Button size="sm" variant="secondary" className="min-w-20" onClick={() => add(u)} disabled={pending} loading={addingId === u.id} loadingLabel="Adding…">Add</Button>
          </li>
        ))}
      </ul>
      {showEmpty ? <p className="mt-2 text-sm text-muted">No one found. Check the spelling, or use their exact email.</p> : null}
    </div>
  );
}

export function MemberActions({
  groupId, userId, name, role, net, viewerIsAdmin, isSelf,
}: { groupId: string; userId: string; name: string; role: "admin" | "member"; net: number; viewerIsAdmin: boolean; isSelf: boolean }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<"role" | "remove" | null>(null);

  function run(kind: "role" | "remove", fn: () => Promise<{ ok: boolean; message?: string }>, closeAfter = true) {
    setWhich(kind);
    start(async () => {
      const res = await fn();
      if (!res.ok) toast(res.message ?? "Something went wrong.", "error");
      else toast(res.message ?? "Done.");
      if (closeAfter) setOpen(false);
      setWhich(null);
    });
  }

  const canRemove = viewerIsAdmin || isSelf;
  return (
    <div className="flex items-center gap-2">
      {viewerIsAdmin ? (
        <Button size="sm" variant="ghost" disabled={pending} loading={which === "role"} loadingLabel="Saving…"
          onClick={() => run("role", () => setMemberRole(groupId, userId, role === "admin" ? "member" : "admin"), false)}>
          {role === "admin" ? "Remove admin" : "Make admin"}
        </Button>
      ) : null}
      {canRemove ? <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{isSelf ? "Leave" : "Remove"}</Button> : null}
      <Sheet open={open} onOpenChange={setOpen} title={isSelf ? "Leave this group?" : `Remove ${name}?`}
        description={net === 0 ? "Their past expenses and settlements stay in the history." : undefined}>
        {net !== 0 ? (
          <p className="mb-4 text-sm">
            {isSelf ? "You have" : `${name} has`} an unsettled balance of <Money paise={net} tone={net < 0 ? "owe" : "owed"} />.
            Settle up first, then try again.
          </p>
        ) : null}
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="danger" className="flex-1" disabled={pending || net !== 0} loading={which === "remove"} loadingLabel={isSelf ? "Leaving…" : "Removing…"} onClick={() => run("remove", () => removeMember(groupId, userId))}>
            {isSelf ? "Leave group" : "Remove"}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
