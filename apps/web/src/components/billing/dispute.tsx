"use client";

import {
  checkDisputeFile, DISPUTE_ANSWER_MAX, DISPUTE_FILE_TYPES, DISPUTE_REASON_HELP, DISPUTE_REASON_LABELS, DISPUTE_FILES_TOO_BIG, disputeAnswer, firmDate, formatMoney,
} from "@spector/core";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { acceptDispute } from "@/app/(paper)/(app)/invoices/correction-actions";
import { formatDay, type InvoiceDetail } from "@/lib/billing";
import type { InvoiceDispute, InvoicePayment } from "@/lib/billing-pay";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Checkbox, Field, FOCUS_RING, Sheet, Textarea } from "../ui";
import { ActionDialog } from "./action-dialog";

/*
 * A disputed payment (M5, slice 4d), after Stripe's, for a law firm: what the client's bank says, the day to answer by,
 * and the firm's one answer. A bank reads that answer, so it starts from dates and amounts and never from the work, and
 * the invoice's own PDF goes only when someone chooses to send it.
 */

/** What the invoice says about a dispute, and what can be done about it. */
export function DisputeNotice({
  invoice,
  readOnly = false,
  dispute: d,
  payment,
  today,
  remindersOn,
}: {
  invoice: InvoiceDetail;
  readOnly?: boolean;
  dispute: InvoiceDispute;
  payment: InvoicePayment | undefined;
  today: string;
  remindersOn: boolean;
}) {
  const amount = formatMoney(d.amountCents);
  // What the payment still pays on this invoice; the rest was kept as the client's credit.
  const paidHere = d.amountCents - d.creditCents;
  if (d.status === "won") return null;
  if (d.status === "lost") {
    // Said until the invoice is settled some other way.
    if (invoice.status !== "open" && invoice.status !== "uncollectible") return null;
    return (
      <Callout tone="warn" title={`The client's bank took back ${amount}`}>
        {d.accepted ? "The firm accepted the dispute" : d.answer === null ? "No answer reached the bank in time" : "The bank decided for the client"}
        {d.closedOn ? ` on ${formatDay(d.closedOn)}` : ""}, so {d.creditCents > 0 ? `${formatMoney(paidHere)} is owed again here, and the ${formatMoney(d.creditCents)} kept as their credit is gone` : "this invoice is owed again"}.
        {d.answer === null ? null : (
          <div className="mt-2">
            <SeeAnswer dispute={d} />
          </div>
        )}
      </Callout>
    );
  }
  if (d.answer !== null) {
    return (
      <Callout title={`The client's bank is deciding on a ${amount} payment`}>
        Answered{d.respondedOn ? ` ${formatDay(d.respondedOn)}` : ""}
        {d.respondedByName ? ` by ${d.respondedByName}` : ""}.{d.decidesOn ? ` A decision is expected by ${formatDay(d.decidesOn)}.` : ""} The bank holds the money until then.
        <div className="mt-2">
          <SeeAnswer dispute={d} />
        </div>
      </Callout>
    );
  }
  const late = d.respondBy < today;
  return (
    <Callout tone="danger" title={`The client's bank disputed a ${amount} payment`}>
      {DISPUTE_REASON_LABELS[d.reason]}. The bank holds the money and decides who keeps it.{" "}
      {d.accepted ? "The firm accepted, and the bank is closing it." : late ? `The time to answer passed on ${formatDay(d.respondBy)}.` : `Answer by ${formatDay(d.respondBy)}, or the client gets it back.`}
      {invoice.status === "open" && remindersOn ? " No reminder goes to the client meanwhile." : ""}
      {d.accepted || late ? null : invoice.canCredit && !readOnly ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <Respond invoice={invoice} dispute={d} payment={payment} />
          <ActionDialog
            label="Accept dispute"
            title="Accept the dispute?"
            description={`The client keeps the ${amount}${afterAccepting(paidHere, d.creditCents)} The ${formatMoney(d.feeCents)} dispute fee isn't returned. This can't be undone.`}
            confirm="Accept dispute"
            confirmVariant="destructive"
            run={() => acceptDispute(d.id)}
          />
        </div>
      ) : (
        " The matter's lead attorney, an admin or the owner can answer it."
      )}
    </Callout>
  );
}

/** What accepting does to the books. Credit used on other invoices is owed again there. */
function afterAccepting(paidHere: number, creditCents: number): string {
  if (creditCents === 0) return " and this invoice is owed again.";
  const credit = `the ${formatMoney(creditCents)} kept as their credit is taken back, from any invoice that used it`;
  return paidHere > 0 ? `. ${formatMoney(paidHere)} is owed again on this invoice, and ${credit}.` : `, and ${credit}. Nothing more is owed on this one.`;
}

const size = (bytes: number) => (bytes >= 100_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

function SeeAnswer({ dispute: d }: { dispute: InvoiceDispute }) {
  return (
    <Sheet trigger={<Button size="sm">See the answer</Button>} title="Answer to the bank" description={`${formatMoney(d.amountCents)} disputed ${formatDay(d.openedOn)}`}>
      <div className="flex flex-col gap-5 text-sm">
        <p className="whitespace-pre-line text-ink">{d.answer}</p>
        {d.files.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <h3 className="font-medium text-ink">Files sent</h3>
            <ul className="flex flex-col gap-1">
              {d.files.map((f) => (
                <li key={f.id}>
                  <a href={`/invoices/dispute-files/${f.id}`} target="_blank" rel="noopener" className={`rounded-sm text-cta-ink hover:underline ${FOCUS_RING}`}>
                    {f.name}
                  </a>{" "}
                  <span className="text-muted">{size(f.sizeBytes)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}

function Respond({ invoice, dispute, payment }: { invoice: InvoiceDetail; dispute: InvoiceDispute; payment: InvoicePayment | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary">Respond</Button>
      }
      title="Respond to the dispute"
      description={`${formatMoney(dispute.amountCents)} · answer by ${formatDay(dispute.respondBy)}`}
    >
      {/* Mounted with the sheet, so each opening starts from the invoice's facts. */}
      <RespondForm invoice={invoice} dispute={dispute} payment={payment} close={() => setOpen(false)} />
    </Sheet>
  );
}

function RespondForm({ invoice, dispute: d, payment, close }: { invoice: InvoiceDetail; dispute: InvoiceDispute; payment: InvoicePayment | undefined; close: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const pdf = useId();
  const [text, setText] = useState(() => {
    const sentAt = invoice.events.filter((e) => e.type === "sent").map((e) => e.at).sort()[0];
    return disputeAnswer({
      firmName: invoice.firm.name,
      number: invoice.number ?? "",
      totalCents: invoice.totalCents,
      issuedOn: invoice.issuedOn ?? d.openedOn,
      sentOn: sentAt ? firmDate(new Date(sentAt), invoice.firm.timeZone) : null,
      paidCents: payment?.amountCents ?? d.amountCents,
      paidOn: payment?.receivedOn ?? d.openedOn,
      last4: payment?.cardLast4 ?? null,
    });
  });
  const [files, setFiles] = useState<File[]>([]);
  const [withInvoice, setWithInvoice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const add = (picked: FileList | null) => {
    setError(null);
    const next = [...files];
    for (const f of picked ?? []) {
      const problem = checkDisputeFile(f, next);
      if (problem) {
        setError(`${f.name}: ${problem}`);
        break;
      }
      next.push(f);
    }
    setFiles(next);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (text.trim() === "") return setError("Write what the bank should know.");
    setError(null);
    start(async () => {
      const body = new FormData();
      body.set("answer", text.trim());
      if (withInvoice) body.set("withInvoice", "1");
      for (const f of files) body.append("file", f);
      const r = await fetch(`/api/billing/disputes/${d.id}/answer`, { method: "POST", body })
        .then((res) =>
          // Refused by the host before Spector saw it, a 413 isn't ours to read.
          res.status === 413 ? { ok: false, message: DISPUTE_FILES_TOO_BIG } : (res.json() as Promise<{ ok: boolean; message?: string }>),
        )
        .catch(() => ({ ok: false, message: "Couldn't reach Spector. Check your connection, then try again." }));
      if (!r.ok) return setError(r.message ?? "Something went wrong. Try again.");
      close();
      notify("Answer sent to the client's bank");
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-1 text-sm">
        <p className="font-medium text-ink">{DISPUTE_REASON_LABELS[d.reason]}</p>
        <p className="text-ink-2">{DISPUTE_REASON_HELP[d.reason]}</p>
      </div>
      <Field label="Your answer" hint="The client's bank reads this. Keep to dates and amounts, and leave out anything about the case.">
        {({ id, describedBy }) => (
          <Textarea
            id={id}
            aria-describedby={describedBy}
            rows={9}
            maxLength={DISPUTE_ANSWER_MAX}
            value={text}
            onChange={(e) => {
              setError(null);
              setText(e.target.value);
            }}
          />
        )}
      </Field>
      <div className="flex flex-col gap-2">
        <Field label="Files" hint="PDF, JPEG or PNG. Up to 5 files, 4 MB in all." optional>
          {({ id, describedBy }) => (
            <input
              id={id}
              type="file"
              multiple
              accept={DISPUTE_FILE_TYPES.join(",")}
              aria-describedby={describedBy}
              disabled={pending}
              onChange={(e) => {
                add(e.target.files);
                // The list below says what is picked, so the same file can be picked again after it is removed.
                e.target.value = "";
              }}
              className={`text-sm text-ink-2 file:mr-3 file:rounded-md file:border file:border-line-strong file:bg-card file:px-2.5 file:py-1 file:text-sm file:text-ink ${FOCUS_RING}`}
            />
          )}
        </Field>
        {files.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line text-sm" aria-label="Files to send">
            {files.map((f, i) => (
              <li key={`${f.name}:${i}`} className="flex items-center gap-2 py-1">
                <span className="min-w-0 truncate text-ink">{f.name}</span>
                <span className="shrink-0 text-muted">{size(f.size)}</span>
                <Button type="button" size="sm" variant="ghost" className="ml-auto" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}>
                  <X aria-hidden className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="flex items-start gap-2 text-sm">
        <Checkbox id={pdf} checked={withInvoice} onCheckedChange={(on) => setWithInvoice(on === true)} aria-describedby={`${pdf}-why`} className="mt-0.5" />
        <div>
          <label htmlFor={pdf} className="text-ink">
            Send the invoice&apos;s PDF too
          </label>
          <p id={`${pdf}-why`} className="text-xs text-muted">
            Its lines describe the work. Read them first: they may be confidential.
          </p>
        </div>
      </div>
      {error ? <Callout tone="danger">{error}</Callout> : null}
      <div className="flex items-center justify-end gap-2">
        <p className="mr-auto text-xs text-muted">You can answer once.</p>
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          Send to the bank
        </Button>
      </div>
    </form>
  );
}
