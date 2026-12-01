"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/lib/env";
import { toAuthMessage } from "@/lib/errors";
import { emailSchema, otpSchema } from "@/lib/validation/schemas";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"email" | "code">("email");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const callback = `${env.NEXT_PUBLIC_SITE_URL}/auth/callback?next=${encodeURIComponent(next)}`;

  async function google() {
    setBusy(true);
    const { error: e } = await createClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback } });
    if (e) {
      setBusy(false);
      toast(toAuthMessage(e), "error");
    }
  }

  async function sendEmail(ev: React.FormEvent) {
    ev.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setError(undefined);
    setBusy(true);
    const { error: e } = await createClient().auth.signInWithOtp({
      email: parsed.data,
      options: { emailRedirectTo: callback, shouldCreateUser: true },
    });
    setBusy(false);
    if (e) return toast(toAuthMessage(e), "error");
    setEmail(parsed.data);
    setStage("code");
    toast("Check your email for a sign-in link and code.", "info");
  }

  async function verify(ev: React.FormEvent) {
    ev.preventDefault();
    const parsed = otpSchema.safeParse(code);
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setError(undefined);
    setBusy(true);
    const { error: e } = await createClient().auth.verifyOtp({ email, token: parsed.data, type: "email" });
    if (e) {
      setBusy(false);
      return toast(toAuthMessage(e), "error");
    }
    router.replace(next);
    router.refresh();
  }

  return (
    <div className="mt-8 space-y-6">
      <Button variant="secondary" className="w-full" onClick={google} disabled={busy}>
        Continue with Google
      </Button>
      <div className="flex items-center gap-3 text-sm text-muted" aria-hidden>
        <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
      </div>
      {stage === "email" ? (
        <form onSubmit={sendEmail} className="space-y-4" noValidate>
          <Field label="Email" htmlFor="email" error={error}>
            <Input id="email" type="email" inputMode="email" autoComplete="email" value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-invalid={!!error} aria-describedby={error ? "email-error" : undefined} />
          </Field>
          <Button type="submit" className="w-full" disabled={busy}>Email me a link</Button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4" noValidate>
          <p className="text-sm text-muted">We sent a link to {email}. Open it on this device, or enter the code from the email.</p>
          <Field label="Code" htmlFor="code" error={error}>
            <Input id="code" inputMode="numeric" autoComplete="one-time-code" value={code}
              onChange={(e) => setCode(e.target.value)} className="money" aria-invalid={!!error} aria-describedby={error ? "code-error" : undefined} />
          </Field>
          <Button type="submit" className="w-full" disabled={busy}>Sign in</Button>
          <Button variant="ghost" className="w-full" onClick={() => { setStage("email"); setCode(""); setError(undefined); }}>
            Use a different email
          </Button>
        </form>
      )}
    </div>
  );
}
