"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { sendInvoice } from "@/app/(paper)/(app)/invoices/actions";
import type { InvoiceDetail } from "@/lib/billing";
import { billingEmail } from "@/lib/billing-email";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, Field, Textarea } from "../ui";

/*
 * Send invoice (M5, slice 3b): the dialog shows who it goes to and the email as it will read, takes an optional
 * note, and sends. The PDF is attached and the pay link is this invoice's own.
 */
export function SendInvoice({
  invoice,
  emailOn,
  payPath,
  sentBefore,
  openAtStart = false,
}: {
  invoice: InvoiceDetail;
  emailOn: boolean;
  payPath: string | null;
  sentBefore: boolean;
  openAtStart?: boolean;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(openAtStart && !sentBefore);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const to = invoice.recipients.filter((r) => r.kind === "to");
  const cc = invoice.recipients.filter((r) => r.kind === "cc");
  const preview = useMemo(
    () =>
      billingEmail({
        kind: "invoice",
        firmName: invoice.firm.name,
        letterhead: invoice.firm.letterhead,
        number: invoice.number ?? "",
        matterName: invoice.matterName,
        totalCents: invoice.totalCents,
        amountDueCents: invoice.amountDueCents,
        creditedCents: invoice.creditedCents,
        clientCreditCents: invoice.clientCreditCents,
        replacesNumber: invoice.revisionOf?.number ?? null,
        dueOn: invoice.dueOn,
        to,
        // The address is this site's, known once the page is in a browser.
        payUrl: payPath && typeof window !== "undefined" ? `${window.location.origin}${payPath}` : payPath,
        note,
        pdfAttached: true,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `to` is derived from the invoice
    [invoice, payPath, note],
  );
  const can = emailOn && to.length > 0;

  const send = () => {
    setError(null);
    start(async () => {
      const r = await sendInvoice(invoice.id, note);
      if (!r.ok) return setError(r.message);
      setOpen(false);
      setNote("");
      notify(r.sent ? `Invoice sent to ${to.map((t) => t.email).join(", ")}.` : "The mail server didn't take it yet. Spector will try again; the history will say how it went.", r.sent ? undefined : { tone: "danger" });
      router.refresh();
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return;
        setOpen(o);
        if (!o) setError(null);
      }}
      trigger={<Button variant={sentBefore ? "secondary" : "primary"}>{sentBefore ? "Send again" : "Send invoice"}</Button>}
      title={sentBefore ? "Send this invoice again" : "Send invoice"}
      description={can ? "It goes by email with the invoice attached as a PDF and a link to view and pay it." : undefined}
      width={600}
      footer={
        <>
          <Button variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
            {can ? "Cancel" : "Close"}
          </Button>
          {can ? (
            <Button variant="primary" disabled={pending} onClick={send}>
              {pending ? "Sending…" : "Send"}
            </Button>
          ) : null}
        </>
      }
    >
      {!emailOn ? (
        <Callout tone="warn" title="Email isn't set up yet">
          Spector has no mail server to send from. Copy the payment link or download the PDF, and send it from your own mail.
        </Callout>
      ) : to.length === 0 ? (
        <Callout tone="warn" title="Nobody to send it to">
          This invoice names nobody under Bill to, and a finalized invoice keeps its recipients. Copy the payment link or download the PDF, and send it from your own mail.
        </Callout>
      ) : (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-muted">To</dt>
            <dd className="min-w-0 break-words text-ink">{to.map((r) => (r.name ? `${r.name} <${r.email}>` : r.email)).join(", ")}</dd>
            {cc.length ? (
              <>
                <dt className="text-muted">Cc</dt>
                <dd className="min-w-0 break-words text-ink">{cc.map((r) => (r.name ? `${r.name} <${r.email}>` : r.email)).join(", ")}</dd>
              </>
            ) : null}
            <dt className="text-muted">Subject</dt>
            <dd className="min-w-0 break-words text-ink">{preview.subject}</dd>
          </dl>
          <Field label="Add a note" optional hint="Shown above the invoice's details.">
            {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <div className="flex flex-col gap-1.5">
            <p className="text-xs text-muted">The email</p>
            <p data-testid="email-preview" className="max-h-64 overflow-y-auto rounded-md border border-line bg-surface p-3 text-sm break-words whitespace-pre-line text-ink-2" tabIndex={0}>
              {preview.text}
            </p>
          </div>
          {error ? <Callout tone="danger">{error}</Callout> : null}
        </div>
      )}
    </Dialog>
  );
}
