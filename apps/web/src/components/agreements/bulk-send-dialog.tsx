"use client";

import { CircleAlert, CircleCheck, Loader2, Send, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { BulkDraft } from "@/server/agreements/bulk";
import type { AgreementTemplate } from "@/server/agreements/queries";
import { ClientCombobox, type PickedClient } from "../docs/client-combobox";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, Field } from "../ui";

/*
 * Bulk send, as PandaDoc's: one template to several clients. Pick the clients, and Spector makes a draft for each,
 * filled from its own record, then says which are ready. A lawyer sends the ready ones at once (each is still its
 * own agreement, with its own links in the outbox); the rest open to be finished, one by one.
 */

export const MAX_BULK = 25;

type Sending = "waiting" | "sending" | "sent" | { failed: string };

export function BulkSendDialog({ template, canSend, onClose }: { template: AgreementTemplate; canSend: boolean; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [picked, setPicked] = useState<PickedClient[]>([]);
  // A fresh box after each pick, so the next one starts empty.
  const [boxKey, setBoxKey] = useState(0);
  const [made, setMade] = useState<BulkDraft[] | null>(null);
  const [sending, setSending] = useState<Record<string, Sending>>({});
  const [busy, setBusy] = useState(false);
  // A second press (Enter on a button that's already working) waits for the first, rather than repeating it.
  const working = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const ready = made?.filter((d) => d.problems.length === 0) ?? [];
  const sentCount = ready.filter((d) => sending[d.agreement_id] === "sent").length;
  const unsent = ready.length - sentCount;
  const tried = ready.some((d) => sending[d.agreement_id] !== undefined);
  const done = made !== null && ready.length > 0 && unsent === 0;

  const add = (c: PickedClient | null) => {
    if (!c) return;
    setPicked((p) => (p.some((x) => x.id === c.id) || p.length >= MAX_BULK ? p : [...p, c]));
    setBoxKey((k) => k + 1);
  };

  const create = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await agreementAction("create_agreements_for_clients", { template_id: template.id, client_ids: picked.map((c) => c.id) });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      setMade((r.data as { agreements: BulkDraft[] }).agreements);
      router.refresh();
    } catch {
      setError("Spector couldn't be reached. Nothing was made; try again.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const sendReady = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    let sent = 0;
    try {
      // One at a time: each is its own agreement, sent as the lawyer would send it from its page.
      for (const d of ready) {
        if (sending[d.agreement_id] === "sent") continue;
        setSending((s) => ({ ...s, [d.agreement_id]: "sending" }));
        let outcome: Sending;
        try {
          const r = await agreementAction("send_agreement", { agreement_id: d.agreement_id });
          outcome = r.ok ? "sent" : { failed: r.message };
        } catch {
          outcome = { failed: "Spector couldn't be reached. Try again." };
        }
        if (outcome === "sent") sent += 1;
        setSending((s) => ({ ...s, [d.agreement_id]: outcome }));
      }
    } finally {
      working.current = false;
      setBusy(false);
      router.refresh();
    }
    if (sent > 0) notify(`Sent ${sent} ${sent === 1 ? "agreement" : "agreements"}. Their links wait in the Outbox.`);
  };

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && close()}
      width={560}
      title={made ? `${made.length} ${made.length === 1 ? "draft" : "drafts"} of “${template.name}”` : `Send “${template.name}” to several clients`}
      description={
        made
          ? "Each is filled from its own client's record. Ready ones can go now; the rest open to be finished."
          : "Spector makes a draft for each client, filled from its record, and says which are ready to send."
      }
      footer={
        made ? (
          <>
            {done ? (
              <Link href="/agreements/outbox" className="mr-auto self-center text-sm font-medium text-cta-ink hover:underline">
                Open the Outbox
              </Link>
            ) : null}
            <Button variant={done || !canSend || ready.length === 0 ? "primary" : "ghost"} onClick={close} disabled={busy}>
              Done
            </Button>
            {canSend && ready.length > 0 && !done ? (
              <Button variant="primary" onClick={() => void sendReady()} loading={busy}>
                <Send aria-hidden />
                {tried ? `Send ${unsent} remaining` : `Send ${ready.length} ready`}
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void create()} loading={busy} disabled={picked.length === 0}>
              {picked.length > 1 ? `Make ${picked.length} drafts` : "Make the draft"}
            </Button>
          </>
        )
      }
    >
      {error ? (
        <Callout tone="danger" title="Nothing was made">
          {error}
        </Callout>
      ) : null}

      {made === null ? (
        <div className="flex flex-col gap-3">
          <Field label="Clients" hint={picked.length >= MAX_BULK ? `Up to ${MAX_BULK} at once.` : "Add each client it goes to."}>
            {({ id, describedBy }) => (
              <ClientCombobox key={boxKey} id={id} describedBy={describedBy} picked={null} onPick={busy ? () => {} : add} autoFocus />
            )}
          </Field>
          {picked.length > 0 ? (
            <ul aria-label="Picked clients" className="flex flex-wrap gap-1.5">
              {picked.map((c) => (
                <li key={c.id} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pr-1 pl-2.5 text-sm text-ink">
                  {c.name}
                  <button
                    type="button"
                    aria-label={`Remove ${c.name}`}
                    disabled={busy}
                    className="inline-flex size-5 items-center justify-center rounded-full text-icon hover:bg-surface-strong hover:text-ink"
                    onClick={() => setPicked((p) => p.filter((x) => x.id !== c.id))}
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {!canSend && ready.length > 0 ? (
            <Callout tone="info">A lawyer sends them: each is ready on its own page.</Callout>
          ) : null}
          {canSend && ready.length > 0 && !tried ? (
            <p className="text-xs text-muted">
              Each goes out in its own signing order. Anyone at the firm who signs does so in Spector when their turn comes; to sign one before the
              client does, send it from its own page instead.
            </p>
          ) : null}
          {canSend && sentCount > 0 && done ? (
            <Callout tone="ok">
              Sent {sentCount} of {ready.length}. Each signing request waits in the Outbox for you to pass on.
            </Callout>
          ) : null}
          <ul aria-label="Drafts" className="divide-y divide-line rounded-md border border-line">
            {made.map((d) => (
              <BulkRow key={d.agreement_id} draft={d} state={sending[d.agreement_id] ?? "waiting"} />
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}

function BulkRow({ draft: d, state }: { draft: BulkDraft; state: Sending }) {
  const isReady = d.problems.length === 0;
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <span className="mt-0.5 shrink-0">
        {state === "sending" ? (
          <Loader2 aria-hidden className="size-4 animate-spin text-icon" />
        ) : state === "sent" || isReady ? (
          <CircleCheck aria-hidden className="size-4 text-ok-mark" />
        ) : (
          <CircleAlert aria-hidden className="size-4 text-warn-mark" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{d.client_name}</p>
        <p className="text-xs text-muted" role="status">
          {state === "sent"
            ? `Sent${d.client_signer ? ` to ${d.client_signer}` : ""}`
            : state === "sending"
              ? "Sending…"
              : typeof state === "object"
                ? `Not sent: ${state.failed}`
                : isReady
                  ? `Ready${d.client_signer ? ` · ${d.client_signer} signs for the client` : ""}`
                  : d.problems.slice(0, 2).join(" ") + (d.problems.length > 2 ? ` And ${d.problems.length - 2} more.` : "")}
        </p>
        {d.exclusions.map((e) => (
          <p key={e.kind} className="mt-0.5 text-xs text-warn">
            May not be signable electronically: {e.label.toLowerCase()}. Check it before sending.
          </p>
        ))}
      </div>
      <Link href={`/agreements/${d.agreement_id}`} className="shrink-0 self-center text-xs font-medium text-cta-ink hover:underline">
        {isReady || state === "sent" ? "Open" : "Finish"}
      </Link>
    </li>
  );
}
