"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { createGroup, updateGroup } from "@/lib/actions/groups";
import { GROUP_TYPES, GROUP_TYPE_LABELS, groupSchema, type GroupInput, type GroupOutput } from "@/lib/validation/schemas";

export function GroupForm({ initial, groupId }: { initial: GroupInput; groupId?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [formError, setFormError] = useState<string>();
  const { register, handleSubmit, setError, control, formState: { errors } } =
    useForm<GroupInput, unknown, GroupOutput>({ resolver: zodResolver(groupSchema), defaultValues: initial });
  const type = useWatch({ control, name: "groupType" });
  const err = (k: keyof GroupInput) => errors[k]?.message as string | undefined;

  const onSubmit = (data: GroupOutput) => {
    start(async () => {
      setFormError(undefined);
      const raw: GroupInput = { ...data };
      const res = groupId ? await updateGroup(groupId, raw) : await createGroup(raw);
      if (!res.ok) {
        setFormError(res.message);
        for (const [k, v] of Object.entries(res.fieldErrors ?? {})) setError(k as keyof GroupInput, { message: v });
        toast(res.message, "error");
        return;
      }
      toast(res.message ?? "Saved.");
      if (!groupId && "id" in (res.data as object)) router.push(`/groups/${(res.data as { id: string }).id}`);
      else router.refresh();
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <Field label="Group name" htmlFor="name" error={err("name")}>
        <Input id="name" placeholder="Goa trip" {...register("name")} aria-invalid={!!err("name")} />
      </Field>
      <Field label="Type" htmlFor="groupType" error={err("groupType")}>
        <Select id="groupType" {...register("groupType")}>
          {GROUP_TYPES.map((t) => <option key={t} value={t}>{GROUP_TYPE_LABELS[t]}</option>)}
        </Select>
      </Field>
      <Field label="Description (optional)" htmlFor="description" error={err("description")}>
        <Textarea id="description" rows={2} {...register("description")} />
      </Field>
      {type === "trip" ? (
        <div className="space-y-5 border-t border-border pt-5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts (optional)" htmlFor="startDate" error={err("startDate")}>
              <Input id="startDate" type="date" {...register("startDate")} />
            </Field>
            <Field label="Ends (optional)" htmlFor="endDate" error={err("endDate")}>
              <Input id="endDate" type="date" {...register("endDate")} />
            </Field>
          </div>
          <Field label="Photos album link (optional)" htmlFor="photosAlbumUrl" hint="A Google Photos or similar shared link." error={err("photosAlbumUrl")}>
            <Input id="photosAlbumUrl" type="url" inputMode="url" placeholder="https://" {...register("photosAlbumUrl")} />
          </Field>
        </div>
      ) : null}
      <p className="text-sm text-muted">Currency: Indian rupees (₹)</p>
      {formError ? <p role="alert" className="text-sm text-owe">{formError}</p> : null}
      <Button type="submit" className="w-full md:w-auto" loading={pending} loadingLabel={groupId ? "Saving…" : "Creating…"}>{groupId ? "Save changes" : "Create group"}</Button>
    </form>
  );
}
