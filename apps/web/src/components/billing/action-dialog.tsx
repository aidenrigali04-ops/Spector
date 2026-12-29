"use client";

import { useState, useTransition } from "react";
import type { Done } from "@/app/(paper)/(app)/invoices/actions";
import { Button, Callout, Dialog, type ButtonVariant } from "../ui";

/**
 * A step that asks before it acts: the dialog shows what the action answered when it was refused. It has its own
 * button (`label`), or is opened from a menu (`open` and `onOpenChange`).
 */
export function ActionDialog({
  label,
  triggerVariant = "secondary",
  open: held,
  onOpenChange,
  onCloseAutoFocus,
  title,
  description,
  confirm,
  confirmVariant,
  disabled = false,
  run,
  children,
}: {
  label?: string;
  triggerVariant?: ButtonVariant;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where the keyboard goes when it closes, when a menu opened it. */
  onCloseAutoFocus?: (event: Event) => void;
  title: string;
  description: string;
  confirm: string;
  confirmVariant: ButtonVariant;
  disabled?: boolean;
  run: () => Promise<Done>;
  children?: React.ReactNode;
}) {
  const [own, setOwn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const change = (o: boolean) => {
    if (held === undefined) setOwn(o);
    onOpenChange?.(o);
    if (!o) setError(null);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setError(null);
    start(async () => {
      const r = await run();
      if (!r.ok) return setError(r.message);
      change(false);
    });
  };

  return (
    <Dialog
      open={held ?? own}
      onOpenChange={change}
      onCloseAutoFocus={onCloseAutoFocus}
      trigger={label ? <Button variant={triggerVariant}>{label}</Button> : undefined}
      title={title}
      description={description}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {children}
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => change(false)}>
            Cancel
          </Button>
          <Button type="submit" variant={confirmVariant} disabled={pending || disabled}>
            {confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
