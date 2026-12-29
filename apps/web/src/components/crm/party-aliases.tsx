"use client";

import { X } from "lucide-react";
import { useState, useTransition } from "react";
import { addAlias, removeAlias, type AliasResult } from "@/app/(paper)/(app)/matters/actions";
import type { MatterParty } from "@/server/crm/matter-record";
import { Button, Dialog, Input } from "../ui";

/*
 * A party's other names: a person's maiden name, a company's trading name. They belong to the person
 * or client (so every matter sees them), or to the organization named only on this matter. A conflict
 * search looks for them and finds by them, and so does the recheck of a party who joins after conflicts are cleared.
 */

const FAILED: Record<Exclude<AliasResult, { ok: true }>["reason"], string> = {
  invalid: "Type a name of up to 200 characters.",
  missing: "This party was removed, or you no longer have access to it.",
  taken: "That's already one of its names.",
  failed: "Couldn't save. Try again.",
};

export function PartyAliases({ party, open, onOpenChange }: { party: MatterParty; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [draft, setDraft] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const kind = party.kind === "organization" ? "party" : party.kind;
  const target = party.kind === "organization" ? party.id : party.recordId;

  const add = () => {
    const alias = draft.trim();
    if (!alias || !target || pending) return;
    setFailure(null);
    startTransition(async () => {
      let result: AliasResult;
      try {
        result = await addAlias({ kind, target, alias });
      } catch {
        result = { ok: false, reason: "failed" };
      }
      if (result.ok) setDraft("");
      else setFailure(FAILED[result.reason]);
    });
  };

  const remove = (id: string) =>
    startTransition(async () => {
      let result: AliasResult;
      try {
        result = await removeAlias(id);
      } catch {
        result = { ok: false, reason: "failed" };
      }
      if (!result.ok && result.reason !== "missing") setFailure(FAILED[result.reason]);
    });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Also known as`}
      description={`Other names for ${party.name}. Conflict searches use them too.`}
      footer={
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Done
        </Button>
      }
    >
      {party.aliases.length ? (
        <ul aria-label={`Other names for ${party.name}`} className="mb-3 flex flex-col">
          {party.aliases.map((a) => (
            <li key={a.id} className="flex items-center gap-2 py-1 text-sm text-ink">
              <span className="min-w-0 flex-1 truncate">{a.alias}</span>
              <button
                type="button"
                aria-label={`Remove ${a.alias}`}
                disabled={pending}
                onClick={() => remove(a.id)}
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
        <Input aria-label="Another name" placeholder="Another name" value={draft} maxLength={200} onChange={(e) => setDraft(e.target.value)} className="flex-1" />
        <Button type="submit" loading={pending} disabled={!draft.trim()}>
          Add
        </Button>
      </form>
      {failure ? (
        <p role="alert" className="mt-2 text-xs text-danger">
          {failure}
        </p>
      ) : null}
    </Dialog>
  );
}
