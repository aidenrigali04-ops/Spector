"use client";

import { ClientCombobox, type PickedClient } from "@/components/docs/client-combobox";
import { SelectionPopover, type SelectionActionsProps, type SelectionSource } from "@/components/firm/selection-popover";
import { ShellContext } from "@/components/shell/shell-context";
import { Button, Dialog, DialogClose, Field, Input, Kbd, Textarea } from "@/components/ui";
import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from "react";

export const ADD_TO_CLIENT_COPY = "Add to client";
export const ADD_TO_CLIENT_SHORTCUT = "Alt+Shift+N";
export const COPY_COPY = "Copy";
export const COPIED_COPY = "Copied";
export const ADD_TO_CLIENT_FAILED_COPY = "The note couldn't be added. Please try again.";
export const PICK_CLIENT_COPY = "Choose a client.";
export const WRITE_NOTE_COPY = "Write the note first.";
/** The database's limits on a note. */
const TITLE_MAX = 200;
const BODY_MAX = 20_000;

const isShortcut = (e: KeyboardEvent) => e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === "KeyN";

interface Draft {
  text: string;
}

/** Opens the dialog for the selected text. The toolbar sits in a portal; context still reaches it. */
const OpenDraft = createContext<(text: string) => void>(() => {});

/**
 * Text selected inside one answer offers "Add to client" and Copy, beside "Add to client context" when the chat
 * has a matter. "Add to client" (or Alt+Shift+N) opens a dialog: the client (the chat's matter's client, or one
 * picked), an optional title and the text, editable. Saving adds a note to the client that links back to this
 * chat and answer, and the chats on that client's matters then see it as context. A shared, read-only chat
 * offers it too: the note is the member's own, and the server checks the client and the chat. Until the answer
 * is stored (no message id yet) only the matter's popover is offered.
 */
export function AddToClient({
  source,
  conversationId,
  messageId,
  client,
  children,
}: {
  source: SelectionSource;
  conversationId: string | null;
  messageId: string | null;
  /** The chat's matter's client, as the dialog's default. */
  client: PickedClient | null;
  children: ReactNode;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  if (!conversationId || !messageId) return <SelectionPopover source={source}>{children}</SelectionPopover>;
  return (
    <>
      <OpenDraft.Provider value={(text) => setDraft({ text })}>
        <SelectionPopover source={source} actions={ToolbarActions}>
          {children}
        </SelectionPopover>
      </OpenDraft.Provider>
      {draft ? (
        <AddToClientDialog
          key={draft.text}
          text={draft.text}
          client={client}
          conversationId={conversationId}
          messageId={messageId}
          onDone={() => setDraft(null)}
        />
      ) : null}
    </>
  );
}

function ToolbarActions({ text, close }: SelectionActionsProps) {
  const open = useContext(OpenDraft);
  const [copied, setCopied] = useState(false);
  const onAdd = useCallback(() => {
    open(text);
    close();
  }, [open, text, close]);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!isShortcut(e)) return;
      e.preventDefault();
      onAdd();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onAdd]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(close, 1200);
    return () => clearTimeout(t);
  }, [copied, close]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // No clipboard (an insecure page, or refused): the selection is still there to copy by hand.
    }
  }

  return (
    <>
      <Button variant="ghost" size="sm" aria-keyshortcuts={ADD_TO_CLIENT_SHORTCUT} onClick={onAdd}>
        {ADD_TO_CLIENT_COPY}
        <Kbd>{ADD_TO_CLIENT_SHORTCUT}</Kbd>
      </Button>
      <Button variant="ghost" size="sm" onClick={() => void copy()}>
        {copied ? COPIED_COPY : COPY_COPY}
      </Button>
    </>
  );
}

function AddToClientDialog({
  text,
  client,
  conversationId,
  messageId,
  onDone,
}: {
  text: string;
  client: PickedClient | null;
  conversationId: string;
  messageId: string;
  onDone: () => void;
}) {
  const shell = useContext(ShellContext);
  const formId = useId();
  const [picked, setPicked] = useState<PickedClient | null>(client);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(text);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ field: "client" | "body" | null; message: string } | null>(null);

  async function save() {
    if (saving) return;
    if (!picked) return setError({ field: "client", message: PICK_CLIENT_COPY });
    if (!body.trim()) return setError({ field: "body", message: WRITE_NOTE_COPY });
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/clients/${picked.id}/notes-from-chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: title.trim() || null, body: body.trim(), conversationId, messageId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError({ field: null, message: data?.error ?? ADD_TO_CLIENT_FAILED_COPY });
        return;
      }
      shell?.notify(`Added to ${picked.name}`);
      onDone();
    } catch {
      setError({ field: null, message: ADD_TO_CLIENT_FAILED_COPY });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDone();
      }}
      title={ADD_TO_CLIENT_COPY}
      description="Saved as a note on the client, linked to this chat."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Client" error={error?.field === "client" ? error.message : undefined}>
          {(ids) => (
            <ClientCombobox
              id={ids.id}
              describedBy={ids.describedBy}
              invalid={ids.invalid}
              picked={picked}
              onPick={setPicked}
              autoFocus={!client}
            />
          )}
        </Field>
        <Field label="Title" optional>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={title}
              maxLength={TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              autoComplete="off"
            />
          )}
        </Field>
        <Field label="Text" error={error?.field === "body" ? error.message : undefined}>
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              value={body}
              maxLength={BODY_MAX}
              rows={6}
              onChange={(e) => setBody(e.target.value)}
              autoFocus={Boolean(client)}
            />
          )}
        </Field>
        {error && error.field === null ? (
          <p role="alert" className="text-sm text-danger">
            {error.message}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
