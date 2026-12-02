"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { toAuthMessage } from "@/lib/errors";
import { emailSchema } from "@/lib/validation/schemas";

/** Seconds before "Resend link" is enabled again (keeps us under Supabase's email rate limit). */
const RESEND_SECONDS = 60;

export function LoginForm({ next }: { next: string }) {
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<"google" | "email" | "resend" | null>(null);
  const [wait, setWait] = useState(0);

  // Use the origin the person is actually on, not NEXT_PUBLIC_SITE_URL: if that env var points at a
  // protected Vercel team URL, sign-in would land friends on Vercel's "Request access" page.
  const callback = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function google() {
    setBusy("google");
    const { error: e } = await createClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback() } });
    if (e) {
      setBusy(null);
      toast(toAuthMessage(e), "error");
    }
  }

  async function sendLink(address: string, kind: "email" | "resend"): Promise<boolean> {
    setBusy(kind);
    const { error: e } = await createClient().auth.signInWithOtp({
      email: address,
      options: { emailRedirectTo: callback(), shouldCreateUser: true },
    });
    setBusy(null);
    if (e) {
      toast(toAuthMessage(e), "error");
      return false;
    }
    setWait(RESEND_SECONDS);
    return true;
  }

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setError(undefined);
    if (await sendLink(parsed.data, "email")) {
      setEmail(parsed.data);
      setSent(true);
    }
  }

  async function resend() {
    if (wait > 0 || busy) return;
    if (await sendLink(email, "resend")) toast("Sent a new link.", "info");
  }

  return (
    <div className="mt-8 space-y-6">
      <Button variant="secondary" className="w-full" onClick={google} disabled={busy !== null} loading={busy === "google"} loadingLabel="Opening Google…">
        Continue with Google
      </Button>
      <div className="flex items-center gap-3 text-sm text-muted" aria-hidden>
        <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
      </div>
      {!sent ? (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label="Email" htmlFor="email" error={error}>
            <Input id="email" type="email" inputMode="email" autoComplete="email" value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-invalid={!!error} aria-describedby={error ? "email-error" : undefined} />
          </Field>
          <Button type="submit" className="w-full" disabled={busy !== null} loading={busy === "email"} loadingLabel="Sending link…">Email me a link</Button>
        </form>
      ) : (
        <div className="space-y-4" role="status">
          <h2 className="text-lg font-semibold">Check your email</h2>
          <p className="text-muted">
            We sent a sign-in link to <span className="break-all text-text">{email}</span>. Open it on this phone/browser to sign in.
          </p>
          <Button variant="secondary" className="w-full" onClick={resend} disabled={busy !== null || wait > 0} loading={busy === "resend"} loadingLabel="Sending link…">
            {wait > 0 ? `Resend link in ${wait}s` : "Resend link"}
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => { setSent(false); setError(undefined); setWait(0); }}>
            Use a different email
          </Button>
        </div>
      )}
    </div>
  );
}
