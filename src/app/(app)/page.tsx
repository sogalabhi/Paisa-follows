import { requireOnboarded } from "@/lib/auth";

export default async function Home() {
  const { profile } = await requireOnboarded();
  return <h1 className="text-xl font-semibold">Hi, {profile.full_name}</h1>;
}
