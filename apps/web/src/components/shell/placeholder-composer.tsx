"use client";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ArrowUp } from "lucide-react";
import { useId, useState, type FormEvent, type KeyboardEvent } from "react";

/**
 * U4 PLACEHOLDER. A stand-in composer so the frame can be used end to end: a text field and a Send
 * button that check the pasted text in Quick mode. Task U4 replaces it with the real composer (files,
 * modes, long-paste chips). Plug the real one into ChatColumn's `composer` slot.
 * ⌘/Ctrl+Enter sends.
 */
export function PlaceholderComposer({ onSend, busy }: { onSend: (text: string) => Promise<boolean>; busy: boolean }) {
  const [text, setText] = useState("");
  const id = useId();

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (await onSend(text)) setText("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Brief to check
      </label>
      <Textarea
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        rows={3}
        placeholder="Paste a brief"
        className="max-h-[40dvh] resize-none"
      />
      <div className="flex items-center justify-end gap-2">
        <Button type="submit" aria-disabled={busy || undefined}>
          <ArrowUp aria-hidden />
          {busy ? "Starting…" : "Send"}
        </Button>
      </div>
    </form>
  );
}
