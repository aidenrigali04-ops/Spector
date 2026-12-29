"use client";

import { CREDIT_REASON_LABELS, formatMoney } from "@spector/core";
import { MoreHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { sendCreditNote, voidCreditNote } from "@/app/(paper)/(app)/invoices/correction-actions";
import { formatDay, type CreditNote, type InvoiceDetail } from "@/lib/billing";
import { useShell } from "../shell/shell-context";
import { Badge, Field, FOCUS_RING, IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Table, TBody, TD, TH, THead, Textarea } from "../ui";
import { ActionDialog } from "./action-dialog";

/** An invoice's credit notes: each one's number (its PDF), why, and what it took off; email it, or void it. */
export function InvoiceCreditNotes({ invoice, readOnly = false, notes, emailOn }: { invoice: InvoiceDetail; readOnly?: boolean; notes: CreditNote[]; emailOn: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const [voiding, setVoiding] = useState<CreditNote | null>(null);
  const [reason, setReason] = useState("");
  /** Each row's menu button, and the one the open dialog came from. */
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const from = useRef<string | null>(null);
  const [pending, start] = useTransition();
  if (notes.length === 0) return null;
  const pdf = (n: CreditNote) => `/invoices/${invoice.id}/credit-notes/${n.id}/pdf`;
  const canEmail = !readOnly && emailOn && invoice.recipients.some((r) => r.kind === "to");

  const send = (n: CreditNote) =>
    start(async () => {
      const r = await sendCreditNote(n.id);
      if (!r.ok) return notify(`${n.number} wasn't sent. ${r.message}`, { tone: "danger" });
      notify(r.sent ? `${n.number} emailed` : "The mail server didn't take it yet. Spector will try again.", r.sent ? undefined : { tone: "danger" });
      router.refresh();
    });

  return (
    <section aria-labelledby="invoice-credit-notes" className="flex flex-col gap-3">
      <h2 id="invoice-credit-notes" className="text-base font-semibold text-ink">
        Credit notes
      </h2>
      <Table label="Credit notes">
        <THead>
          <tr>
            <TH>Number</TH>
            <TH>Issued</TH>
            <TH>For</TH>
            <TH>Status</TH>
            <TH align="right">Amount</TH>
            <TH>
              <span className="sr-only">Actions</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {notes.map((n) => (
            <tr key={n.id}>
              <TD className="whitespace-nowrap">
                <a href={pdf(n)} target="_blank" rel="noopener" className={`rounded-sm font-medium text-ink tabular-nums hover:underline ${FOCUS_RING}`}>
                  {n.number}
                </a>
              </TD>
              <TD className="whitespace-nowrap text-ink-2">{formatDay(n.issuedOn)}</TD>
              <TD className="py-2">
                <p className="line-clamp-2 text-ink">{n.lines.map((l) => l.description).join("; ")}</p>
                <p className="text-xs text-muted">
                  {CREDIT_REASON_LABELS[n.reason]}
                  {n.issuedByName ? ` · ${n.issuedByName}` : ""}
                  {n.taxCents > 0 ? ` · includes ${formatMoney(n.taxCents)} tax` : ""}
                  {n.refundedCents > 0 ? ` · ${formatMoney(n.refundedCents)} refunded` : ""}
                  {n.keptCents > 0 ? ` · ${formatMoney(n.keptCents)} kept as credit` : ""}
                  {n.creditBackCents > 0 ? ` · ${formatMoney(n.creditBackCents)} back to their credit` : ""}
                  {n.voidReason ? ` · Voided: ${n.voidReason}` : ""}
                </p>
              </TD>
              <TD>{n.status === "void" ? <Badge tone="neutral">Void</Badge> : <Badge tone="ok">Issued</Badge>}</TD>
              <TD numeric className={n.status === "void" ? "text-muted line-through" : undefined}>
                {formatMoney(n.totalCents)}
              </TD>
              <TD className="w-10">
                <Menu>
                  <MenuTrigger
                    asChild
                    ref={(el) => {
                      if (el) buttons.current.set(n.id, el);
                    }}
                  >
                    <IconButton label={`Actions for ${n.number}`} size="sm" disabled={pending}>
                      <MoreHorizontal aria-hidden className="size-4" />
                    </IconButton>
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem asChild>
                      <a href={`${pdf(n)}?download=1`}>Download PDF</a>
                    </MenuItem>
                    {n.status === "issued" && canEmail ? <MenuItem onSelect={() => send(n)}>Email to client</MenuItem> : null}
                    {n.status === "issued" && !readOnly && invoice.canCredit && n.refundedCents + n.keptCents + n.creditBackCents === 0 ? (
                      <>
                        <MenuSeparator />
                        <MenuItem
                          destructive
                          onSelect={() => {
                            setReason("");
                            from.current = n.id;
                            setVoiding(n);
                          }}
                        >
                          Void credit note
                        </MenuItem>
                      </>
                    ) : null}
                  </MenuContent>
                </Menu>
              </TD>
            </tr>
          ))}
        </TBody>
      </Table>
      <ActionDialog
        open={voiding !== null}
        onOpenChange={(o) => {
          if (!o) setVoiding(null);
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (from.current) buttons.current.get(from.current)?.focus();
        }}
        title={`Void ${voiding?.number ?? "credit note"}?`}
        description={`${formatMoney(voiding?.totalCents ?? 0)} is owed on this invoice again. The credit note keeps its number. This can't be undone.`}
        confirm="Void credit note"
        confirmVariant="destructive"
        disabled={reason.trim() === ""}
        run={async () => {
          const r = await voidCreditNote(voiding!.id, reason);
          if (r.ok) router.refresh();
          return r;
        }}
      >
        <Field label="Reason" hint="Up to 500 characters. It is kept with the credit note.">
          {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </ActionDialog>
    </section>
  );
}
