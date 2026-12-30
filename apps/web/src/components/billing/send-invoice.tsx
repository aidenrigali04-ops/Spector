"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { sendInvoice } from "@/app/(paper)/(app)/invoices/actions";
import { invoicePayLink } from "@/app/(paper)/(app)/invoices/payments/actions";
import type { InvoiceDetail } from "@/lib/billing";
import { billingEmail, MAIL_LINK_MAX, mailLink } from "@/lib/billing-email";
import { openMail } from "../portal/mail-link";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, Field, Textarea } from "../ui";
import { DraftReminder, type DraftedNote } from "./draft-reminder";

const LINK = "font-medium text-cta-ink hover:underline";

/*
 * Send invoice (M5, slice 3b): the dialog shows who it goes to and the email as it will read, takes an optional
 * note, and sends. The PDF is attached and the pay link is this invoice's own. Where Spector has no mail server, or the
 * invoice names nobody, the same email opens in the person's own mail app, or is copied, and they send it there
 * (Slice 6f). On an invoice that's past due, Spector can draft the note.
 */
export function SendInvoice({
  invoice,
  emailOn,
  payPath,
  sentBefore,
  openAtStart = false,
  draftsFor = null,
}: {
  invoice: InvoiceDetail;
  emailOn: boolean;
  payPath: string | null;
  sentBefore: boolean;
  openAtStart?: boolean;
  /** Who is asking, where Spector can draft the note for them: the invoice is past due and nothing holds a reminder back. */
  draftsFor?: string | null;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(openAtStart && !sentBefore);
  const [note, setNote] = useState("");
  const [drafted, setDrafted] = useState<DraftedNote | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What came of opening or copying it. */
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const noteBox = useRef<HTMLTextAreaElement>(null);
  const to = invoice.recipients.filter((r) => r.kind === "to");
  const cc = invoice.recipients.filter((r) => r.kind === "cc");
  const ownMail = !emailOn || to.length === 0;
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
        // A mail app takes no file from a link: they attach it themselves.
        pdfAttached: !ownMail,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `to` is derived from the invoice
    [invoice, payPath, note, ownMail],
  );

  const send = () => {
    setError(null);
    start(async () => {
      const r = await sendInvoice(invoice.id, note);
      if (!r.ok) return setError(r.message);
      setOpen(false);
      setNote("");
      setDrafted(null);
      notify(r.sent ? `Invoice sent to ${to.map((t) => t.email).join(", ")}.` : "The mail server didn't take it yet. Spector will try again; the history will say how it went.", r.sent ? undefined : { tone: "danger" });
      router.refresh();
    });
  };
  /** The link in the email opens nothing until it's made. */
  const withLink = (then: () => Promise<void>) => {
    setError(null);
    setSaid(null);
    start(async () => {
      const r = await invoicePayLink(invoice.id);
      if (!r.ok) return setError(r.message);
      await then();
    });
  };
  const copied = () =>
    navigator.clipboard.writeText(preview.text).then(
      () => true,
      () => false,
    );
  const openInMail = () =>
    withLink(async () => {
      const link = mailLink(preview, to, cc);
      if (link.length <= MAIL_LINK_MAX) {
        openMail(link);
        return setSaid("It's in your mail app. Attach the PDF and send it from there.");
      }
      const took = await copied();
      openMail(mailLink({ subject: preview.subject }, to, cc));
      setSaid(took ? "The email is too long for your mail app to take from here, so it's copied. Paste it in, and attach the PDF." : "The email is too long for your mail app to take from here. Select it below, copy it, and paste it in.");
    });
  const copy = () => withLink(async () => setSaid((await copied()) ? "Email copied. Paste it into your own mail, and attach the PDF." : "Couldn't copy it. Select the email and copy it."));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return;
        setOpen(o);
        if (!o) {
          setError(null);
          setSaid(null);
        }
      }}
      trigger={<Button variant={sentBefore ? "secondary" : "primary"}>{sentBefore ? "Send again" : "Send invoice"}</Button>}
      title={sentBefore ? "Send this invoice again" : "Send invoice"}
      description={ownMail ? "It opens in your own mail app, with a link to view and pay it, and you send it from there." : "It goes by email with the invoice attached as a PDF and a link to view and pay it."}
      width={600}
      footer={
        <>
          {/* On a phone the three don't fit on one line, and the dialog's own corner closes it. */}
          <Button variant="ghost" disabled={pending} onClick={() => setOpen(false)} className={ownMail ? "max-sm:hidden" : undefined}>
            {ownMail ? "Close" : "Cancel"}
          </Button>
          {ownMail ? (
            <>
              <Button disabled={pending} onClick={copy}>
                Copy email
              </Button>
              <Button variant="primary" disabled={pending} onClick={openInMail}>
                Open in your mail app
              </Button>
            </>
          ) : (
            <Button variant="primary" disabled={pending} onClick={send}>
              {pending ? "Sending…" : "Send"}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {ownMail ? (
          <p className="text-sm text-ink-2">
            {emailOn ? "This invoice names nobody under Bill to, so add the address in your mail app." : "Email isn't set up in Spector yet."}{" "}
            <a href={`/invoices/${invoice.id}/pdf?download=1`} className={LINK}>
              Download the PDF
            </a>{" "}
            to attach it. The history won&apos;t show an email you send yourself.
          </p>
        ) : null}
        <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          {to.length ? (
            <>
              <dt className="text-muted">To</dt>
              <dd className="min-w-0 wrap-anywhere text-ink">{to.map((r) => (r.name ? `${r.name} <${r.email}>` : r.email)).join(", ")}</dd>
            </>
          ) : null}
          {cc.length ? (
            <>
              <dt className="text-muted">Cc</dt>
              <dd className="min-w-0 wrap-anywhere text-ink">{cc.map((r) => (r.name ? `${r.name} <${r.email}>` : r.email)).join(", ")}</dd>
            </>
          ) : null}
          <dt className="text-muted">Subject</dt>
          <dd className="min-w-0 wrap-anywhere text-ink">{preview.subject}</dd>
        </dl>
        {draftsFor ? (
          <DraftReminder
            me={draftsFor}
            invoiceId={invoice.id}
            note={note}
            drafted={drafted}
            onDraft={(d) => {
              setDrafted(d);
              setNote(d.text);
              noteBox.current?.focus();
            }}
          />
        ) : null}
        <Field label="Add a note" optional hint="Shown above the invoice's details.">
          {({ id, describedBy }) => (
            <Textarea
              ref={noteBox}
              id={id}
              aria-describedby={describedBy}
              rows={drafted ? 6 : 2}
              maxLength={1000}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                if (!e.target.value.trim()) setDrafted(null);
              }}
            />
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-muted">The email</p>
          {/* It breaks inside the payment link too, or the link holds the whole dialog wider than a phone. */}
          <p data-testid="email-preview" className="max-h-64 overflow-y-auto max-sm:max-h-36 rounded-md border border-line bg-surface p-3 text-sm wrap-anywhere whitespace-pre-line text-ink-2" tabIndex={0}>
            {preview.text}
          </p>
        </div>
        {ownMail ? (
          <p role="status" className="min-h-5 text-sm text-ink-2">
            {said}
          </p>
        ) : null}
        {error ? <Callout tone="danger">{error}</Callout> : null}
      </div>
    </Dialog>
  );
}
