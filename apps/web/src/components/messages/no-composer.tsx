"use client";

import { ASK_MAX } from "@spector/core/messages";
import { type ReactNode, type Ref, useImperativeHandle, useRef, useState } from "react";
import { Button, Input } from "@/components/ui";
import { type ComposerHandle, ONLY_YOU } from "./composer";

/**
 * What stands where the message box would, for whoever can read a conversation and not post in it: why, and a field to
 * ask Spector about it, which posts nothing. Its keyboard comes and goes through the same handle as the box's.
 */
export function NoComposer({ ref, onAsk, children }: { ref?: Ref<ComposerHandle>; onAsk?: (question: string) => void; children: ReactNode }) {
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => field.current?.focus(), attach: () => {} }));
  return (
    <div className="m-4 mt-0 flex shrink-0 flex-col gap-2 rounded-md border border-line bg-surface px-4 py-3 text-sm text-muted">
      <p role="status">{children}</p>
      {onAsk ? (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            // Ask can't be pressed once the field is empty, so the keyboard doesn't stay on it.
            field.current?.focus();
            const question = typed.trim();
            if (!question) return;
            setTyped("");
            onAsk(question);
          }}
        >
          <div className="flex items-center gap-2">
            <Input ref={field} aria-label="Ask Spector about this conversation" placeholder="Ask Spector about this conversation" value={typed} maxLength={ASK_MAX} onChange={(e) => setTyped(e.currentTarget.value)} className="min-w-0 flex-1" />
            <Button type="submit" variant="primary" disabled={!typed.trim()}>
              Ask
            </Button>
          </div>
          <p className="text-xs">{ONLY_YOU}</p>
        </form>
      ) : null}
    </div>
  );
}
