"use client";

import { useId, useState } from "react";
import { Button, Dialog, DialogClose, Field, Textarea } from "../ui";

/** A short question with one text answer: what came back, why it's sent back, why a send failed. */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  label,
  hint,
  optional,
  submit,
  onSubmit,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  label: string;
  /** Who reads it, when that isn't only the firm. */
  hint?: string;
  optional?: boolean;
  submit: string;
  onSubmit: (text: string) => Promise<boolean>;
  /** What the answer is about, above the question. */
  children?: React.ReactNode;
}) {
  const [text, setText] = useState("");
  const formId = useId();
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setText("");
        onOpenChange(o);
      }}
      title={title}
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} disabled={!optional && !text.trim()}>
            {submit}
          </Button>
        </>
      }
    >
      {children}
      <form
        id={formId}
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onSubmit(text.trim())) {
            setText("");
            onOpenChange(false);
          }
        }}
      >
        <Field label={label} hint={hint} optional={optional}>
          {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} value={text} onChange={(e) => setText(e.currentTarget.value)} autoFocus rows={3} />}
        </Field>
      </form>
    </Dialog>
  );
}
