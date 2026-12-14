"use client";

import { Ban, BellRing, Copy, FileCheck2, MoreHorizontal, Trash2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementDetail } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, Field, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Textarea } from "../ui";

/*
 * The agreement page's More menu, as PandaDoc's: remind, the signed copy, duplicate, and the lawyer's ways back
 * (revert to a draft, void). Each runs the same registry action the chat proposes.
 */

const open = (status: AgreementDetail["status"]) => status === "sent" || status === "viewed";

export function AgreementMenu({ agreement: a, onReminded }: { agreement: AgreementDetail; onReminded: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [dialog, setDialog] = useState<"void" | "revert" | null>(null);
  const lawyer = a.canSend;

  const remind = async () => {
    const r = await agreementAction("remind_agreement", { agreement_id: a.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    const n = (r.data as { reminded: number }).reminded;
    notify(n === 1 ? "1 reminder is ready to pass on" : `${n} reminders are ready to pass on`);
    router.refresh();
    onReminded();
  };
  const duplicate = async () => {
    const r = await agreementAction("duplicate_agreement", { agreement_id: a.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Made a copy of “${a.title}”`);
    router.push(`/agreements/${(r.data as { agreement_id: string }).agreement_id}`);
  };
  const remove = async () => {
    const r = await agreementAction("delete_agreement", { agreement_id: a.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Moved “${a.title}” to the trash`);
    router.push("/agreements");
  };

  const waitingOn = a.recipients.filter((r) => r.role !== "cc" && (r.status === "sent" || r.status === "viewed"));
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" aria-label="More actions" className="px-2">
            <MoreHorizontal aria-hidden />
          </Button>
        </MenuTrigger>
        <MenuContent align="end" className="min-w-56">
          {lawyer && open(a.status) && waitingOn.length > 0 ? (
            <MenuItem onSelect={remind}>
              <BellRing aria-hidden />
              Remind {waitingOn.length === 1 ? waitingOn[0]!.name : `${waitingOn.length} signers`}
            </MenuItem>
          ) : null}
          {a.status !== "draft" ? (
            <MenuItem onSelect={() => window.open(`/agreements/${a.id}/certificate`, "_blank", "noopener")}>
              <FileCheck2 aria-hidden />
              {a.status === "completed" ? "Signed copy and certificate" : "Copy and audit trail"}
            </MenuItem>
          ) : null}
          <MenuItem onSelect={duplicate}>
            <Copy aria-hidden />
            Duplicate
          </MenuItem>
          {lawyer && a.status !== "draft" && a.status !== "completed" ? (
            <>
              <MenuSeparator />
              <MenuItem onSelect={() => setDialog("revert")}>
                <Undo2 aria-hidden />
                Revert to draft
              </MenuItem>
              {open(a.status) ? (
                <MenuItem onSelect={() => setDialog("void")} destructive>
                  <Ban aria-hidden />
                  Void
                </MenuItem>
              ) : null}
            </>
          ) : null}
          <MenuSeparator />
          <MenuItem onSelect={remove} destructive>
            <Trash2 aria-hidden />
            Move to trash
          </MenuItem>
        </MenuContent>
      </Menu>
      {dialog === "void" ? <VoidDialog agreement={a} onClose={() => setDialog(null)} /> : null}
      {dialog === "revert" ? <RevertDialog agreement={a} onClose={() => setDialog(null)} /> : null}
    </>
  );
}

/** Void, saying why: the reason stays with the firm, and anyone who had a link is told it's withdrawn. */
function VoidDialog({ agreement: a, onClose }: { agreement: AgreementDetail; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const told = new Set(a.outbox.filter((m) => m.kind === "request" && m.handled_at).map((m) => m.to_email)).size;
  const go = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("void_agreement", { agreement_id: a.id, reason });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify(`Voided “${a.title}”`);
      router.refresh();
      onClose();
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="Void this agreement?"
      description="Its signing links stop working, and nobody else can sign it. To change it and send it again instead, revert it to a draft."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" loading={busy} disabled={!reason.trim()} onClick={go}>
            Void
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Why" hint="For the firm's record. Signers aren't shown it.">
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              value={reason}
              maxLength={500}
              rows={3}
              autoFocus
              placeholder="The terms changed after our call"
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <p className="text-sm text-ink-2">
          {told === 0
            ? "Nobody has been sent a link yet, so there's nobody to tell."
            : told === 1
              ? "The one person who has a link gets a notice to pass on."
              : `The ${told} people who have a link each get a notice to pass on.`}
        </p>
        {error ? (
          <Callout tone="danger" title="Not voided">
            {error}
          </Callout>
        ) : null}
      </div>
    </Dialog>
  );
}

/** Back to a draft to change it: says what is cleared first. */
function RevertDialog({ agreement: a, onClose }: { agreement: AgreementDetail; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const signed = a.recipients.filter((r) => r.status === "signed" || r.status === "approved");
  const go = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("revert_agreement", { agreement_id: a.id });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify("Back to a draft. Send it again when it's ready.");
      router.refresh();
      onClose();
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="Revert to a draft?"
      description="You can change it and send it again. Every signing link sent for it stops working."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={signed.length > 0 ? "destructive" : "primary"} loading={busy} onClick={go}>
            Revert to draft
          </Button>
        </>
      }
    >
      {signed.length > 0 ? (
        <Callout tone="warn" title={signed.length === 1 ? "A signature is cleared" : `${signed.length} signatures are cleared`}>
          {signed.map((r) => r.name).join(" and ")} will have to sign again.
        </Callout>
      ) : null}
      {error ? (
        <div className="mt-3">
          <Callout tone="danger" title="Not reverted">
            {error}
          </Callout>
        </div>
      ) : null}
    </Dialog>
  );
}
