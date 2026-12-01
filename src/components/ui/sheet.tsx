"use client";
import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";

/** Bottom sheet (centered dialog on desktop). 150ms fade/slide only; reduced motion handled in CSS. */
export function Sheet({
  open, onOpenChange, title, description, children,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="pf-fade-in fixed inset-0 z-40 bg-text/40" />
        <Dialog.Content className="pf-slide-up fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-lg rounded-t-md border border-border bg-surface p-5 md:bottom-auto md:top-1/2 md:-translate-y-1/2 md:rounded-md">
          <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="mt-1 text-sm text-muted">{description}</Dialog.Description>
          ) : (
            <Dialog.Description className="sr-only">{title}</Dialog.Description>
          )}
          <div className="mt-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
