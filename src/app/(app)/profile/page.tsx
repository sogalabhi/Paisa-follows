import type { Metadata } from "next";
import { requireOnboarded } from "@/lib/auth";
import { ProfileForm } from "@/components/app/profile-form";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const { supabase, user, profile } = await requireOnboarded();
  const { data: pay } = await supabase.from("profile_payment_details").select("upi_id, phone").eq("user_id", user.id).maybeSingle();
  return (
    <div className="max-w-md">
      <div className="mb-6 flex items-center gap-3">
        <Avatar name={profile.full_name ?? ""} url={profile.avatar_url} className="h-12 w-12 text-sm" />
        <div>
          <h1 className="text-xl font-semibold">{profile.full_name}</h1>
          <p className="text-sm text-muted">@{profile.username} · {user.email}</p>
        </div>
      </div>
      <ProfileForm
        mode="edit"
        initial={{ fullName: profile.full_name ?? "", username: profile.username ?? "", upiId: pay?.upi_id ?? "", phone: pay?.phone ?? "" }}
      />
      <form action="/auth/signout" method="post" className="mt-10 border-t border-border pt-6">
        <Button type="submit" variant="secondary" className="w-full">Sign out</Button>
      </form>
    </div>
  );
}
