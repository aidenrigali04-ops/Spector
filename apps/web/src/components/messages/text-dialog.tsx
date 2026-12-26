"use client";

import { useState } from "react";
import { Button, Dialog, Field, Input, Textarea } from "@/components/ui";
import type { Result } from "@/server/messages/write";
import { offline } from "./use-messages";

export interface TextDialogProps<T> {
  title: string;
  description?: string;
  label: string;
  value: string;
  max: number;
  /** A few lines of text, and not one. */
  lines?: boolean;
  /** What to say under the field about what's typed. */
  hint?: (text: string) => string | undefined;
  /** It can't be left empty. */
  required?: boolean;
  /** What the button says. */
  action?: string;
  save: (text: string) => Promise<Result<T>>;
  onSaved: (data: T) => void;
  onClose: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}

/** Asks for one piece of text: a channel's name, its topic, what it's for, a section's name. */
export function TextDialog<T>({ title, description, label, value, max, lines = false, hint, required = false, action = "Save", save, onSaved, onClose, onCloseAutoFocus }: TextDialogProps<T>) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = !required || Boolean(text.trim());
  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    const r = await save(text).catch(offline("Nothing was saved."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    onClose();
    onSaved(r.data);
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!ready} onClick={() => void submit()}>
            {action}
          </Button>
        </>
      }
    >
      <Field label={label} hint={hint?.(text)} error={problem}>
        {(f) => {
          const props = { id: f.id, "aria-describedby": f.describedBy, invalid: f.invalid, value: text, maxLength: max, autoFocus: true };
          return lines ? (
            <Textarea {...props} onChange={(e) => setText(e.target.value)} />
          ) : (
            <Input
              {...props}
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void submit();
              }}
            />
          );
        }}
      </Field>
    </Dialog>
  );
}
