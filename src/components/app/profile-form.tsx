"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { safeNextPath } from "@/lib/safe-redirect";
import { saveProfile } from "@/lib/actions/profile";
import { profileSchema, type ProfileInput, type ProfileOutput } from "@/lib/validation/schemas";

/** `next` (onboarding only) is where to go once the profile is saved, e.g. back to the invite the person came from. */
export function ProfileForm({ initial, mode, next }: { initial: ProfileInput; mode: "onboarding" | "edit"; next?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [formError, setFormError] = useState<string>();
  const {
    register, handleSubmit, setError, formState: { errors },
  } = useForm<ProfileInput, unknown, ProfileOutput>({ resolver: zodResolver(profileSchema), defaultValues: initial });

  const onSubmit = (_: ProfileOutput, ev?: React.BaseSyntheticEvent) => {
    // Send the raw form values; the server re-validates and normalises everything itself.
    const form = new FormData((ev?.target as HTMLFormElement) ?? undefined);
    const raw: ProfileInput = {
      fullName: String(form.get("fullName") ?? ""), username: String(form.get("username") ?? ""),
      upiId: String(form.get("upiId") ?? ""), phone: String(form.get("phone") ?? ""),
    };
    start(async () => {
      setFormError(undefined);
      const res = await saveProfile(raw);
      if (!res.ok) {
        setFormError(res.message);
        for (const [k, v] of Object.entries(res.fieldErrors ?? {})) setError(k as keyof ProfileInput, { message: v });
        toast(res.message, "error");
        return;
      }
      toast(res.message ?? "Saved.");
      if (mode === "onboarding") router.replace(safeNextPath(next));
      router.refresh();
    });
  };

  const err = (k: keyof ProfileInput) => (errors[k]?.message as string | undefined);
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <Field label="Full name" htmlFor="fullName" error={err("fullName")}>
        <Input id="fullName" autoComplete="name" {...register("fullName")} aria-invalid={!!err("fullName")} />
      </Field>
      <Field label="Username" htmlFor="username" hint="3 to 20 letters, numbers or underscores. Friends find you by this." error={err("username")}>
        <Input id="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} {...register("username")} aria-invalid={!!err("username")} />
      </Field>
      <fieldset className="space-y-5 border-t border-border pt-5">
        <legend className="sr-only">Payment details</legend>
        <p className="text-sm text-muted">
          {mode === "onboarding"
            ? "Optional, but friends can pay you in one tap if you add your UPI ID. "
            : ""}
          Only people who share a group with you can see your UPI ID and phone number.
        </p>
        <Field label="UPI ID (optional)" htmlFor="upiId" hint="Like name@okhdfcbank" error={err("upiId")}>
          <Input id="upiId" autoCapitalize="none" autoCorrect="off" spellCheck={false} {...register("upiId")} aria-invalid={!!err("upiId")} />
        </Field>
        <Field label="Phone (optional)" htmlFor="phone" hint="10-digit Indian mobile number" error={err("phone")}>
          <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" {...register("phone")} aria-invalid={!!err("phone")} />
        </Field>
      </fieldset>
      {formError ? <p role="alert" className="text-sm text-owe">{formError}</p> : null}
      <Button type="submit" className="w-full" loading={pending} loadingLabel={mode === "onboarding" ? "Continuing…" : "Saving…"}>
        {mode === "onboarding" ? "Continue" : "Save changes"}
      </Button>
    </form>
  );
}
