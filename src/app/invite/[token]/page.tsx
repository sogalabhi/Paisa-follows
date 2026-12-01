import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { loadInvitePreview, type InvitePreview } from "@/lib/data/invite";
import { invitePath, isInviteToken } from "@/lib/invite";
import { GROUP_TYPE_LABELS } from "@/lib/validation/schemas";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { InviteActions, ForgetInvite } from "./invite-actions";

// Nothing about the group goes into the metadata: link previews (WhatsApp, search) get only generic text, and the
// token never leaves in a Referer header.
export const metadata: Metadata = {
  title: "Group invite",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Valid = Extract<InvitePreview, { valid: true }>;

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">{children}</main>;
}

function Summary({ p }: { p: Valid }) {
  return (
    <p className="mt-2 text-muted">
      {GROUP_TYPE_LABELS[p.groupType]} · {p.memberCount} {p.memberCount === 1 ? "member" : "members"}
      {p.inviterFirstName ? ` · invited by ${p.inviterFirstName}` : ""}
    </p>
  );
}

function Invalid() {
  return (
    <Shell>
      <ForgetInvite />
      <p className="text-sm text-muted">Paisa Follows</p>
      <h1 className="mt-2 text-2xl font-semibold">This invite link doesn&apos;t work anymore.</h1>
      <p className="mt-2 text-muted">Ask the group admin for a new one.</p>
      <Link href="/" className={cn(buttonVariants(), "mt-8")}>Go to Groups</Link>
    </Shell>
  );
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isInviteToken(token)) return <Invalid />;

  const supabase = await createClient();
  const user = await getSessionUser(supabase);

  if (!user) {
    const preview = await loadInvitePreview(supabase, token);
    if (!preview.valid) return <Invalid />;
    // The proxy has already stored the token in the pf_invite cookie; `next` is the primary route back here.
    const login = `/login?next=${encodeURIComponent(invitePath(token))}`;
    return (
      <Shell>
        <p className="text-sm text-muted">Paisa Follows</p>
        <h1 className="mt-2 text-2xl font-semibold">
          You&apos;ve been invited to join <span className="break-words">{preview.groupName}</span>
        </h1>
        <Summary p={preview} />
        <Link href={login} className={cn(buttonVariants(), "mt-8")}>Sign in to join</Link>
        <p className="mt-3 text-sm text-muted">New to Paisa Follows? Signing in creates your account, then brings you back here.</p>
      </Shell>
    );
  }

  const [preview, profile] = await Promise.all([
    loadInvitePreview(supabase, token),
    supabase.from("profiles").select("full_name, username").eq("id", user.id).maybeSingle(),
  ]);
  if (!preview.valid) return <Invalid />;
  if (!profile.data?.username || !profile.data.full_name) {
    redirect(`/onboarding?next=${encodeURIComponent(invitePath(token))}`);
  }

  if (preview.alreadyMember) {
    return (
      <Shell>
        <p className="text-sm text-muted">Paisa Follows</p>
        <h1 className="mt-2 text-2xl font-semibold">You&apos;re already in this group</h1>
        <p className="mt-2 text-muted"><span className="break-words">{preview.groupName}</span> · {preview.memberCount} {preview.memberCount === 1 ? "member" : "members"}</p>
        <InviteActions token={token} groupName={preview.groupName} mode="open" />
      </Shell>
    );
  }

  return (
    <Shell>
      <p className="text-sm text-muted">Paisa Follows</p>
      <h1 className="mt-2 text-2xl font-semibold">
        Join <span className="break-words">{preview.groupName}</span>?
      </h1>
      <Summary p={preview} />
      <p className="mt-4 text-sm text-muted">
        You&apos;ll be added as a member and can see this group&apos;s expenses and balances. Joining as {profile.data.full_name}.
      </p>
      <InviteActions token={token} groupName={preview.groupName} mode="join" />
    </Shell>
  );
}
