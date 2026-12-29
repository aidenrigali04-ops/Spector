"use client";

import { Pencil, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { addAlias, removeAlias, type AliasResult } from "@/app/(paper)/(app)/matters/actions";
import type { OtherName } from "@/server/crm/other-names";
import { EmptyCell } from "./cells";
import { ON_HOVER } from "./properties";
import { Button, Dialog, IconButton, Input } from "../ui";

/*
 * What else somebody goes by: a person's maiden name, a company's trading name, the name of a record merged into this
 * one. They belong to the client or the person, so every matter sees them, or to an organization named only on one
 * matter. A conflict search looks for them and finds by them, and so does the recheck of a party who joins after
 * conflicts are cleared.
 */

export interface Named {
  kind: "client" | "person" | "party";
  id: string;
  name: string;
}

const FAILED: Record<Exclude<AliasResult, { ok: true }>["reason"], string> = {
  view_only: "You can view this, not change it.",
  invalid: "Type a name of up to 200 characters.",
  missing: "This was removed, or you no longer have access to it.",
  taken: "That's already one of its names.",
  failed: "Couldn't save. Try again.",
};

/** The names, each with a way to remove it, and a field for another. */
export function OtherNamesDialog({ of, names, open, onOpenChange }: { of: Named; names: OtherName[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [draft, setDraft] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  /** What was done last, for a screen reader: the list changes without a word. */
  const [done, setDone] = useState("");
  const [pending, startTransition] = useTransition();
  const field = useRef<HTMLInputElement>(null);

  const begin = () => {
    setFailure(null);
    setDone("");
  };

  const add = () => {
    const alias = draft.trim();
    if (!alias || pending) return;
    begin();
    startTransition(async () => {
      let result: AliasResult;
      try {
        result = await addAlias({ kind: of.kind, target: of.id, alias });
      } catch {
        result = { ok: false, reason: "failed" };
      }
      if (!result.ok) return setFailure(FAILED[result.reason]);
      setDone(`Added ${alias}`);
      // Unless the next one is being typed already.
      setDraft((d) => (d.trim() === alias ? "" : d));
    });
  };

  const remove = ({ id, alias }: OtherName) => {
    begin();
    startTransition(async () => {
      let result: AliasResult;
      try {
        result = await removeAlias(id);
      } catch {
        result = { ok: false, reason: "failed" };
      }
      if (!result.ok && result.reason !== "missing") return setFailure(FAILED[result.reason]);
      setDone(`Removed ${alias}`);
      // Its button is gone, and the keyboard with it.
      field.current?.focus();
    });
  };

  const close = () => {
    begin();
    setDraft("");
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      // In the field, not on the first name's Remove, where the next key pressed would take that name off.
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        field.current?.focus();
      }}
      title="Also known as"
      description={`Other names for ${of.name}. Conflict searches use them too.`}
      footer={
        <Button variant="secondary" onClick={close}>
          Done
        </Button>
      }
    >
      {names.length ? (
        <ul aria-label={`Other names for ${of.name}`} className="mb-3 flex flex-col">
          {names.map((a) => (
            <li key={a.id} className="flex items-center gap-2 py-1 text-sm text-ink">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{a.alias}</span>
              <button
                type="button"
                aria-label={`Remove ${a.alias}`}
                disabled={pending}
                onClick={() => remove(a)}
                className="inline-flex size-6 items-center justify-center rounded-sm text-icon hover:bg-surface-strong hover:text-ink [&>svg]:size-4"
              >
                <X aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-sm text-muted">No other names yet.</p>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input
          ref={field}
          aria-label="Another name"
          placeholder="Another name"
          value={draft}
          maxLength={200}
          onChange={(e) => setDraft(e.target.value)}
          className="flex-1"
        />
        <Button type="submit" loading={pending} disabled={!draft.trim()}>
          Add
        </Button>
      </form>
      <p role="status" className="sr-only">
        {done}
      </p>
      {failure ? (
        <p role="alert" className="mt-2 text-xs text-danger">
          {failure}
        </p>
      ) : null}
    </Dialog>
  );
}

/** "Also known as", among what a client's or a person's record says about them. */
export function OtherNames({ of, names, readOnly }: { of: Named; names: OtherName[]; readOnly: boolean }) {
  const [open, setOpen] = useState(false);
  const pencil = useRef<HTMLButtonElement>(null);
  const shown = names.length ? names.map((n) => n.alias).join(", ") : <EmptyCell />;
  return (
    <div className="group/prop min-w-0">
      <dt className="text-xs text-muted">Also known as</dt>
      <dd className="mt-0.5 flex min-h-6 min-w-0 items-start gap-0.5 text-sm text-ink">
        {readOnly ? (
          <div className="min-w-0 flex-1 py-0.5 [overflow-wrap:anywhere]">{shown}</div>
        ) : (
          <>
            {/* As every property here: a click on the value edits it, and the pencil is the way in from the keyboard. */}
            <div
              onClick={() => pencil.current?.click()}
              className="-mx-1 min-w-0 flex-1 cursor-pointer rounded-sm px-1 py-0.5 [overflow-wrap:anywhere] transition-colors group-hover/prop:bg-surface"
            >
              {shown}
            </div>
            <IconButton ref={pencil} label="Edit other names" size="xs" onClick={() => setOpen(true)} className={ON_HOVER}>
              <Pencil aria-hidden />
            </IconButton>
            <OtherNamesDialog of={of} names={names} open={open} onOpenChange={setOpen} />
          </>
        )}
      </dd>
    </div>
  );
}
