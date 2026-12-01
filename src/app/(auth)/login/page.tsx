import type { Metadata } from "next";
import { LoginForm } from "./login-form";
import { safeNextPath } from "@/lib/safe-redirect";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <h1 className="text-2xl font-semibold">Paisa Follows</h1>
      <p className="mt-2 text-muted">Split expenses with friends. Settle up over UPI. Free, no limits.</p>
      {sp.error ? (
        <p role="alert" className="mt-6 text-sm text-owe">That sign-in link didn&apos;t work. It may have expired, already been used, or been opened in a different browser than the one you asked from. Request a new link below.</p>
      ) : null}
      <LoginForm next={safeNextPath(sp.next)} />
    </main>
  );
}
