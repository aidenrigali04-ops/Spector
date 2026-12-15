"use client";

import type { RecipientRole, RecipientStatus } from "@spector/core/agreements";
import { KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import { useShell } from "../shell/shell-context";
import { Button, Input } from "../ui";

/*
 * An access code on a recipient's link, as PandaDoc's passcode: the lawyer sets it and tells the recipient
 * themselves; their link then opens only once the code is entered. Spector keeps it hashed, so it's shown only
 * while it's typed here, never again.
 */

const tidy = (code: string) => code.replace(/\s/g, "").toUpperCase();
export const ACCESS_CODE = /^[A-Z0-9]{6,20}$/;

/** Whether a lawyer can set, change or remove a recipient's code now (the database says the same). */
export function canSetAccessCode(
  agreement: { canSend: boolean; status: string; expires_at: string | null },
  r: { in_app: boolean; role: RecipientRole; status: RecipientStatus },
  now = new Date(),
): boolean {
  const open =
    agreement.status === "draft" ||
    ((agreement.status === "sent" || agreement.status === "viewed") && (!agreement.expires_at || new Date(agreement.expires_at) > now));
  return agreement.canSend && open && !r.in_app && r.role !== "cc" && (r.status === "pending" || r.status === "sent" || r.status === "viewed");
}

/**
 * Whether a lawyer can remove a code: any recipient while the agreement is open, so someone who has since joined
 * the firm isn't left behind one.
 */
export function canRemoveAccessCode(agreement: { canSend: boolean; status: string; expires_at: string | null }, now = new Date()): boolean {
  return canSetAccessCode(agreement, { in_app: false, role: "signer", status: "pending" }, now);
}

/** A code that's easy to say on the phone: six digits, from the browser's own random numbers. */
export function suggestCode(): string {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(n[0]! % 1_000_000).padStart(6, "0");
}

export function AccessCode({
  agreementId,
  recipient: r,
  editable,
  removable = editable,
}: {
  agreementId: string;
  recipient: { id: string; name: string; access_code: boolean };
  /** Can set or change it. */
  editable: boolean;
  /** Can remove it (defaults to editable). */
  removable?: boolean;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const first = r.name.split(" ")[0] || r.name;

  const save = (next: string | null) =>
    start(async () => {
      setError(null);
      const res = await agreementAction("set_agreement_access_code", { agreement_id: agreementId, recipient_id: r.id, code: next });
      if (!res.ok) {
        if (next === null) notify(res.message);
        else setError(res.message);
        return;
      }
      notify(next === null ? `Removed the access code for ${r.name}` : `Access code ${r.access_code ? "changed" : "set"}. Tell ${first} yourself: ${next}`);
      setEditing(false);
      setCode("");
      router.refresh();
    });

  if (editing) {
    const ready = ACCESS_CODE.test(tidy(code));
    return (
      <form
        className="mt-2 flex flex-col gap-2 rounded-md bg-surface p-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) {
            setError("An access code is 6 to 20 letters or digits.");
            return;
          }
          save(tidy(code));
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setEditing(false);
          }
        }}
      >
        <div className="flex items-center gap-1.5">
          <Input
            aria-label={`Access code for ${r.name}`}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            maxLength={24}
            autoFocus
            invalid={!!error}
            className="h-8 font-mono text-sm tracking-widest"
          />
          <Button type="button" variant="ghost" size="xs" onClick={() => setCode(suggestCode())}>
            Suggest
          </Button>
        </div>
        <p className={error ? "text-xs text-danger" : "text-xs text-muted"}>
          {error ??
            `Tell ${first} the code yourself, by phone or in person: Spector never sends it, and can't show it again once saved.${r.access_code ? " Anyone who entered the old one enters this one." : ""}`}
        </p>
        <div className="flex items-center gap-1.5">
          <Button type="submit" variant="primary" size="xs" loading={busy}>
            {r.access_code ? "Change code" : "Save code"}
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => setEditing(false)} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  if (r.access_code) {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="flex items-center gap-1 text-ink-2">
          <KeyRound aria-hidden className="size-3" />
          Opens with an access code
        </span>
        {editable ? (
          <Button variant="ghost" size="xs" onClick={() => setEditing(true)}>
            Change
          </Button>
        ) : null}
        {removable ? (
          <Button variant="ghost" size="xs" loading={busy} onClick={() => save(null)}>
            Remove
          </Button>
        ) : null}
      </div>
    );
  }

  return editable ? (
    <Button variant="ghost" size="xs" className="mt-1.5 -ml-2" onClick={() => setEditing(true)}>
      <KeyRound aria-hidden />
      Add access code
    </Button>
  ) : null;
}
