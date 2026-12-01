import type { Metadata } from "next";
import { requireOnboarded, requireUser } from "@/lib/auth";
import { ProfileForm } from "@/components/app/profile-form";
import { SignOutForm } from "@/components/app/sign-out-button";
import { Avatar } from "@/components/ui/avatar";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const { supabase, user } = await requireUser();
  // Independent reads run together. The account email comes from a fresh getUser() (not the token's claims).
  const [{ profile }, { data: pay }, { data: account }] = await Promise.all([
    requireOnboarded(),
    supabase.from("profile_payment_details").select("upi_id, phone").eq("user_id", user.id).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  const email = account.user?.email ?? user.email;
  return (
    <div className="max-w-md">
      <div className="mb-6 flex items-center gap-3">
        <Avatar name={profile.full_name ?? ""} url={profile.avatar_url} className="h-12 w-12 text-sm" />
        <div>
          <h1 className="text-xl font-semibold">{profile.full_name}</h1>
          <p className="text-sm text-muted">@{profile.username} · {email}</p>
        </div>
      </div>
      <ProfileForm
        mode="edit"
        initial={{ fullName: profile.full_name ?? "", username: profile.username ?? "", upiId: pay?.upi_id ?? "", phone: pay?.phone ?? "" }}
      />
      <SignOutForm />
    </div>
  );
}
