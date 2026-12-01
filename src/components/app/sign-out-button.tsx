"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Plain POST to /auth/signout; the button shows it is working until the redirect lands. */
export function SignOutForm() {
  const [busy, setBusy] = useState(false);
  return (
    <form action="/auth/signout" method="post" onSubmit={() => setBusy(true)} className="mt-10 border-t border-border pt-6">
      <Button type="submit" variant="secondary" className="w-full" loading={busy} loadingLabel="Signing out…">Sign out</Button>
    </form>
  );
}
