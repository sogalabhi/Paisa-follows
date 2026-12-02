import { Suspense } from "react";
import { headers } from "next/headers";
import { env } from "@/lib/env";
import { originFromHeaders } from "@/lib/request-origin";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { loadGroup } from "@/lib/data/group";
import { uuidSchema } from "@/lib/validation/schemas";
import { BackLink, SectionTitle } from "@/components/ui/page-header";
import { GroupForm } from "@/components/app/group-form";
import { AddMember, MemberActions } from "@/components/app/member-tools";
import { InviteLink } from "@/components/app/invite-link";
import { InviteSkel } from "@/components/app/skeletons";
import { loadGroupInvite } from "@/lib/data/invite";
import { Avatar } from "@/components/ui/avatar";
import type { SupabaseClient } from "@supabase/supabase-js";

export const metadata: Metadata = { title: "Group settings" };

/** Admins only. Streams in on its own, so the rest of the page isn't held up by it. */
async function InviteSection({ supabase, groupId, groupName }: { supabase: SupabaseClient; groupId: string; groupName: string }) {
  const invite = await loadGroupInvite(supabase, groupId);
  if (!invite) return <p role="alert" className="text-sm text-owe">We couldn&apos;t load the invite link. Please refresh.</p>;
  const h = await headers();
  const origin = originFromHeaders((n) => h.get(n), env.NEXT_PUBLIC_SITE_URL);
  return <InviteLink groupId={groupId} groupName={groupName} initial={invite} origin={origin} />;
}

export default async function GroupSettings({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  if (!uuidSchema.safeParse(groupId).success) notFound();
  const { supabase, user } = await requireUser();
  const bundle = await loadGroup(supabase, groupId, user.id);
  if (!bundle) notFound();
  const { group, members, viewerIsAdmin } = bundle;
  const active = members.filter((m) => m.status === "active");
  const former = members.filter((m) => m.status === "removed");

  return (
    <div className="max-w-md">
      <BackLink href={`/groups/${groupId}`} label={group.name} />
      <h1 className="mb-2 mt-2 text-2xl font-semibold">Group settings</h1>

      {viewerIsAdmin ? (
        <GroupForm
          groupId={groupId}
          initial={{
            name: group.name, groupType: group.group_type, description: group.description ?? "",
            startDate: group.start_date ?? "", endDate: group.end_date ?? "", photosAlbumUrl: group.photos_album_url ?? "",
          }}
        />
      ) : (
        <p className="text-sm text-muted">Only group admins can edit group details and add members.</p>
      )}

      <SectionTitle>Members</SectionTitle>
      <ul className="divide-y divide-border border-y border-border">
        {active.map((m) => (
          <li key={m.userId} className="py-3">
            <div className="flex items-center gap-3">
              <Avatar name={m.fullName} url={m.avatarUrl} />
              <div className="min-w-0 flex-1">
                <p className="truncate">{m.userId === user.id ? `${m.fullName} (you)` : m.fullName}</p>
                <p className="truncate text-sm text-muted">@{m.username} · {m.role === "admin" ? "Admin" : "Member"}</p>
              </div>
            </div>
            <div className="mt-2 flex justify-end">
              <MemberActions
                groupId={groupId} userId={m.userId} name={m.fullName} role={m.role} net={m.net}
                viewerIsAdmin={viewerIsAdmin} isSelf={m.userId === user.id}
              />
            </div>
          </li>
        ))}
      </ul>
      {former.length ? (
        <>
          <SectionTitle>Former members</SectionTitle>
          <ul className="divide-y divide-border border-y border-border text-sm text-muted">
            {former.map((m) => <li key={m.userId} className="py-2.5">{m.fullName}</li>)}
          </ul>
          <p className="mt-2 text-sm text-muted">Their past expenses and settlements stay in the history.</p>
        </>
      ) : null}

      {viewerIsAdmin ? (
        <>
          <SectionTitle>Invite link</SectionTitle>
          <Suspense fallback={<InviteSkel />}>
            <InviteSection supabase={supabase} groupId={groupId} groupName={group.name} />
          </Suspense>
          <div className="mt-8">
            <AddMember groupId={groupId} />
          </div>
        </>
      ) : null}
    </div>
  );
}
