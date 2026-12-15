"use client";

import type { RecipientRole, RecipientStatus } from "@spector/core/agreements";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { ChangedRecipient } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { Button, Field, Input } from "../ui";

/*
 * Change a recipient of an agreement out for signature, as PandaDoc's "change recipient": someone else in their
 * place (or their name put right) without reverting it, so nobody who signed has to sign again. The note under the
 * form says what will happen before it does: whose link stops working, and when the new person gets theirs.
 */

export interface ChangeableRecipient {
  id: string;
  name: string;
  email: string;
  role: RecipientRole;
  status: RecipientStatus;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");

/** Whether a recipient can still be changed: the agreement is out for signature and they haven't acted on it. */
export function canChangeRecipient(agreement: { status: string; expires_at: string | null }, r: { status: RecipientStatus }, now = new Date()) {
  const open = (agreement.status === "sent" || agreement.status === "viewed") && (!agreement.expires_at || new Date(agreement.expires_at) > now);
  return open && (r.status === "pending" || r.status === "sent" || r.status === "viewed");
}

/**
 * What the change will do, said before it's made. A different email is a different link, whether or not the name
 * changes too (the same person at a new address is told at the new one).
 */
export function changeNote(r: ChangeableRecipient, name: string, email: string): string {
  const to = email.trim();
  const same = to.toLowerCase() === r.email.toLowerCase();
  const who = tidy(name) || "the new recipient";
  const waiting = r.status === "sent" || r.status === "viewed";
  if (r.role === "cc") return same ? "Their name is corrected. They get the signed copy." : `${cap(who)} gets the signed copy at ${to} instead.`;
  if (same) return waiting ? "Their name is corrected. The link they have keeps working." : "Their name is corrected.";
  return waiting
    ? `The link sent to ${r.email} stops working, and ${who} gets a new one at ${to}.`
    : `Nothing has gone to ${r.email} yet. ${cap(who)} gets a link at ${to} when it's their turn.`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The toast once it's done, by what became of the link. */
function doneText(name: string, r: ChangedRecipient): string {
  if (r.link === "kept") return `Corrected ${name}`;
  if (r.link === "later") return `Changed to ${name}: they get a link when it's their turn`;
  if (r.link === "new") return r.in_app ? `Changed to ${name}: they sign in Spector` : `Changed to ${name}: their link is ready to pass on`;
  return `Changed to ${name}`;
}

export function ChangeRecipient({ agreementId, recipient: r, onDone }: { agreementId: string; recipient: ChangeableRecipient; onDone: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [name, setName] = useState(r.name);
  const [email, setEmail] = useState(r.email);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const same = email.trim().toLowerCase() === r.email.toLowerCase();
  const unchanged = same && tidy(name) === r.name && email.trim() === r.email;

  return (
    <form
      aria-label={`Change ${r.name}`}
      className="mt-2 flex flex-col gap-3 rounded-md border border-line bg-paper p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!tidy(name) || !EMAIL.test(email.trim())) {
          setError("Give a name and a valid email.");
          return;
        }
        if (unchanged) return;
        start(async () => {
          const res = await agreementAction("change_agreement_recipient", {
            agreement_id: agreementId,
            recipient_id: r.id,
            name: tidy(name),
            email: email.trim(),
            reason: reason.trim() || null,
          });
          if (!res.ok) {
            setError(res.message);
            return;
          }
          notify(doneText(tidy(name), res.data as ChangedRecipient));
          onDone();
          router.refresh();
        });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onDone();
        }
      }}
    >
      <Field label="Name">{({ id }) => <Input id={id} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} autoFocus />}</Field>
      <Field label="Email" error={error ?? undefined}>
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            type="email"
            value={email}
            maxLength={320}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(null);
            }}
          />
        )}
      </Field>
      <Field label="Why" optional hint="Kept on its history.">
        {({ id, describedBy }) => (
          <Input id={id} value={reason} maxLength={500} aria-describedby={describedBy} onChange={(e) => setReason(e.target.value)} />
        )}
      </Field>
      <div className="flex flex-col gap-1 text-xs text-muted" aria-live="polite">
        <p>{changeNote(r, name, email)}</p>
        {/* Someone else, not the same person at a new address: the text may name the one they replace. */}
        {!same && tidy(name) !== r.name && r.role !== "cc" ? (
          <p>The agreement&apos;s text stays as sent: if it names {r.name}, revert it to a draft instead.</p>
        ) : null}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving} disabled={unchanged}>
          {same ? "Correct" : "Change"}
        </Button>
      </div>
    </form>
  );
}
