"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import type { Person } from "@/server/messages/panels";
import { openDirect } from "@/server/messages/people-actions";
import { PeoplePicker } from "./people-picker";
import { offline } from "./use-messages";

/** The most people a group message is to, you aside. */
const MOST = 8;

export interface NewMessageProps {
  /** Everyone in the firm, you among them. */
  people: Person[];
  me: string;
  onClose: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}

/**
 * Whom a new message is to: a colleague, two to eight of them for a group, or yourself for a note. It opens the
 * conversation there already is with them, or a new one.
 */
export function NewMessage({ people, me, onClose, onCloseAutoFocus }: NewMessageProps) {
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  /** The message whose tools had the keyboard: they're hidden by the time this closes. */
  const message = useRef<HTMLElement | null>(null);
  const [chosen, setChosen] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const full = chosen.length >= MOST;
  const alone = chosen.some((p) => p.id === me);
  const go = async () => {
    if (!chosen.length) return;
    setBusy(true);
    const r = await openDirect(chosen.filter((p) => p.id !== me).map((p) => p.id)).catch(offline("The conversation wasn't opened."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    onClose();
    router.push(`/messages/${r.data}`);
    // The sidebar has it from now on.
    router.refresh();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        message.current = document.activeElement?.closest<HTMLElement>("[data-message-id]") ?? null;
        field.current?.focus();
      }}
      onCloseAutoFocus={(e) => {
        if (!message.current?.isConnected) return onCloseAutoFocus?.(e);
        e.preventDefault();
        message.current.focus({ preventScroll: true });
      }}
      title="New message"
      description="Choose a colleague, or several for a group. Choose yourself to keep a note."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!chosen.length} onClick={() => void go()}>
            Open conversation
          </Button>
        </>
      }
    >
      <PeoplePicker
        ref={field}
        label="To"
        lead="To:"
        // A note to yourself is to nobody else.
        people={full || alone ? [] : chosen.length ? people.filter((p) => p.id !== me) : people}
        me={me}
        chosen={chosen}
        onChange={(next) => {
          setChosen(next);
          setProblem(null);
        }}
        onEnter={() => void go()}
        nobody={(typed) => (full ? "A group message can have up to nine people, you included." : alone ? "Only you will see it." : typed ? "No one in the firm matches." : "Everyone in the firm is in it.")}
      />
      {problem ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {problem}
        </p>
      ) : null}
    </Dialog>
  );
}
