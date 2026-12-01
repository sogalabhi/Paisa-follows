import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { ProfileForm } from "@/components/app/profile-form";

export const metadata: Metadata = { title: "Set up your profile" };

export default async function OnboardingPage() {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase.from("profiles").select("full_name, username").eq("id", user.id).maybeSingle();
  if (profile?.username && profile.full_name) redirect("/");
  return (
    <main className="mx-auto max-w-sm px-5 py-10">
      <h1 className="text-2xl font-semibold">Welcome. Set up your profile.</h1>
      <p className="mb-8 mt-2 text-muted">This is how your friends will see you.</p>
      <ProfileForm mode="onboarding" initial={{ fullName: profile?.full_name ?? "", username: "", upiId: "", phone: "" }} />
    </main>
  );
}
