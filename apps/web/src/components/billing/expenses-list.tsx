"use client";

import { WORK_STATE_LABELS, formatMoney, parseMoney } from "@spector/core";
import { clsx } from "clsx";
import { Paperclip, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteExpense, saveExpense, type ExpenseInput } from "@/app/(paper)/(app)/invoices/time/actions";
import { formatDay } from "@/lib/billing";
import { expenseTypeName, type FirmExpenseType } from "@/lib/billing-lists";
import { matterLabel, type TimeMatter, type WorkItem } from "@/lib/billing-time";
import { RECEIPT_ACCEPT, RECEIPT_RULE, receiptToSend } from "@/lib/receipts";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Callout, Dialog, EmptyState, Field, FOCUS_RING, Input, Segmented, Sheet } from "../ui";
import { BillingNav } from "./billing-nav";
import { ExportButton } from "./export-dialog";
import { NativeSelect } from "./native-select";
import { STATE_TONES } from "./time-sheet";

/*
 * Expenses (M5, Slice 2a): what was spent on a matter, as QuickBooks' expense list: date, matter, type, what it
 * was, the receipt and the amount. An expense on an invoice is shown as such and doesn't change, though a missing
 * receipt can still be attached.
 */

const FRAME = "mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-6 md:px-6";

export function ExpensesList({
  today,
  items,
  matters,
  types,
  viewer,
  seesBilling,
  administers,
  everyone,
  exportsOn = false,
}: {
  today: string;
  items: WorkItem[];
  matters: TimeMatter[];
  /** The firm's expense types, the removed ones too: expenses can still have those. */
  types: FirmExpenseType[];
  viewer: { id: string; name: string };
  seesBilling: boolean;
  administers: boolean;
  everyone: boolean;
  /** Whether the database can record an export yet. */
  exportsOn?: boolean;
}) {
  const [sheet, setSheet] = useState<{ expense: WorkItem | null } | null>(null);
  const unbilled = items.filter((i) => i.state === "unbilled" && i.billable === "billable").reduce((s, i) => s + i.amountCents, 0);

  return (
    <div className={FRAME}>
      <BillingNav current="expenses" seesBilling={seesBilling} />
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-base font-semibold text-ink">{everyone ? "Everyone's expenses" : "Your expenses"}</h2>
        {seesBilling ? (
          <nav aria-label="Whose expenses" className="flex rounded-md border border-line p-0.5 text-sm">
            {[
              { label: "Mine", href: "/invoices/expenses", here: !everyone },
              { label: "Everyone", href: "/invoices/expenses?who=all", here: everyone },
            ].map((t) => (
              <Link
                key={t.label}
                href={t.href}
                aria-current={t.here ? "page" : undefined}
                className={clsx("rounded-sm px-2.5 py-1", t.here ? "bg-surface font-medium text-ink" : "text-ink-2 hover:text-ink", FOCUS_RING)}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        ) : null}
        <span className="ml-auto text-sm text-muted">
          Unbilled <span className="font-medium text-ink tabular-nums">{formatMoney(unbilled)}</span>
        </span>
        {exportsOn ? <ExportButton of={{ list: "expenses", today, everyone }} /> : null}
        <Button variant="primary" onClick={() => setSheet({ expense: null })} disabled={matters.length === 0}>
          <Plus aria-hidden />
          New expense
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState title="No expenses in the last year">Record filing fees, couriers, copies and travel against a matter, with the receipt, so they go on the next invoice.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-card">
          <table className="w-full text-sm">
            <caption className="sr-only">Expenses</caption>
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Date</th>
                <th scope="col" className="px-3 py-2 font-medium">Matter</th>
                <th scope="col" className="px-3 py-2 font-medium">Expense</th>
                {everyone ? <th scope="col" className="px-3 py-2 font-medium">Spent by</th> : null}
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-b border-line last:border-0 hover:bg-surface">
                  <td className="px-3 py-2 whitespace-nowrap text-ink-2 tabular-nums">{formatDay(i.day)}</td>
                  <td className="max-w-56 truncate px-3 py-2 text-ink-2">{matterLabel({ number: i.matterNumber, name: i.matterName })}</td>
                  <td className="px-3 py-2">
                    <button type="button" onClick={() => setSheet({ expense: i })} className={clsx("text-left text-ink hover:underline", FOCUS_RING)}>
                      <span className="font-medium">{i.description}</span>
                    </button>
                    <span className="ml-2 text-xs text-muted">
                      {expenseTypeName(types, i.expenseType)}
                      {i.quantity && i.quantity > 1 ? ` · ${i.quantity} × ${formatMoney(i.rateCents)}` : ""}
                    </span>
                    {i.hasReceipt ? (
                      <a href={`/invoices/expenses/${i.id}/receipt`} target="_blank" rel="noreferrer" aria-label={`Receipt for ${i.description}`} className={clsx("ml-2 inline-flex align-middle text-icon hover:text-ink", FOCUS_RING)}>
                        <Paperclip aria-hidden className="size-3.5" />
                      </a>
                    ) : null}
                  </td>
                  {everyone ? <td className="px-3 py-2 text-ink-2">{i.personName}</td> : null}
                  <td className="px-3 py-2">
                    {i.billable === "non_billable" ? (
                      <Badge tone="neutral">Non-billable</Badge>
                    ) : (
                      <Badge tone={STATE_TONES[i.state]}>{i.state === "billed" && i.invoiceNumber ? `Billed · ${i.invoiceNumber}` : WORK_STATE_LABELS[i.state]}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-medium text-ink tabular-nums">{formatMoney(i.billable === "non_billable" ? (i.quantity ?? 1) * i.rateCents : i.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sheet ? <ExpenseSheet key={sheet.expense?.id ?? "new"} expense={sheet.expense} matters={matters} types={types} today={today} viewer={viewer} administers={administers} onClose={() => setSheet(null)} /> : null}
    </div>
  );
}

/** Saves an expense with its receipt, through a route: an action's request is cut off at 1 MB. */
async function sendWithReceipt(e: WorkItem | null, input: ExpenseInput | null, picked: File): Promise<{ ok: true } | { ok: false; message: string }> {
  const receipt = await receiptToSend(picked);
  if ("problem" in receipt) return { ok: false, message: receipt.problem };
  const form = new FormData();
  if (e) {
    form.set("id", e.id);
    form.set("version", String(e.version));
  }
  if (input) form.set("input", JSON.stringify(input));
  form.set("receipt", receipt.file);
  try {
    const res = await fetch("/api/billing/expenses", { method: "POST", body: form });
    // Refused by the host before Spector saw it, a 413 has nothing of ours to read.
    if (res.status === 413) return { ok: false, message: RECEIPT_RULE };
    return (await res.json()) as { ok: true } | { ok: false; message: string };
  } catch {
    return { ok: false, message: "Couldn't reach Spector. Check your connection, then try again." };
  }
}

function ExpenseSheet({
  expense: e,
  matters,
  types,
  today,
  viewer,
  administers,
  onClose,
}: {
  expense: WorkItem | null;
  matters: TimeMatter[];
  types: FirmExpenseType[];
  today: string;
  viewer: { id: string; name: string };
  administers: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const locked = e !== null && e.state !== "unbilled";
  const viewed = e?.viewOnly === true;
  // As the database has it: who spent it, or an admin, and never on a matter they can only view.
  const mine = !viewed && (e === null || e.personId === viewer.id || administers);
  const [matterId, setMatterId] = useState(e?.matterId ?? matters[0]?.id ?? "");
  const [day, setDay] = useState(e?.day ?? today);
  // One removed since stays a choice on the expense that has it.
  const choices = types.filter((t) => !t.removed || t.key === e?.expenseType);
  const [type, setType] = useState(e?.expenseType ?? (choices.find((t) => t.key === "filing_fee") ?? choices[0])?.key ?? "other");
  const [description, setDescription] = useState(e?.description ?? "");
  const [quantity, setQuantity] = useState(String(e?.quantity ?? 1));
  const [unit, setUnit] = useState(e ? (e.rateCents / 100).toFixed(2) : "");
  const [billable, setBillable] = useState(e ? e.billable !== "non_billable" : true);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();
  const qty = /^\d+$/.test(quantity.trim()) ? Number(quantity) : null;
  const unitCents = parseMoney(unit);
  const total = qty !== null && unitCents !== null ? qty * unitCents : null;
  const options = e && !matters.some((m) => m.id === e.matterId) ? [{ id: e.matterId, number: e.matterNumber, name: e.matterName, clientName: e.clientName }, ...matters] : matters;
  // Work on an invoice keeps its figures, but its receipt can still be attached.
  const receiptOnly = locked && mine;

  const save = () => {
    setError(null);
    if (!receiptOnly) {
      if (!matterId) return setError("Choose a matter.");
      if (!description.trim()) return setError("Say what the expense was.");
      if (qty === null || qty < 1) return setError("Enter how many, as a whole number.");
      if (unitCents === null || unitCents < 0) return setError("Enter the cost like 435 or 435.00.");
    }
    startTransition(async () => {
      // Checked above: a receipt-only save sends no figures.
      const input = receiptOnly ? null : { matterId, incurredOn: day, expenseType: type, description, quantity: qty!, unitCents: unitCents!, billable };
      const r = file ? await sendWithReceipt(e, input, file) : await saveExpense(e?.id ?? null, e?.version ?? null, input, null);
      if (!r.ok) return setError(r.message);
      notify(e ? (receiptOnly ? "Receipt attached" : "Expense saved") : `Recorded ${formatMoney(total ?? 0)}`);
      onClose();
      router.refresh();
    });
  };

  const remove = () =>
    startTransition(async () => {
      const r = await deleteExpense(e!.id);
      if (!r.ok) {
        setConfirmDelete(false);
        return setError(r.message);
      }
      notify("Expense deleted");
      onClose();
      router.refresh();
    });

  return (
    <Sheet
      open
      onOpenChange={(o) => (o ? null : onClose())}
      title={e ? "Expense" : "New expense"}
      description={e ? `${e.personName} · ${formatDay(e.day)}` : undefined}
      footer={
        <div className="flex w-full items-center gap-2">
          {e && !locked && mine ? (
            <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={pending}>
              Delete
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button variant="secondary" onClick={onClose}>
            {(locked && !file) || !mine ? "Close" : "Cancel"}
          </Button>
          {!mine || (locked && !file) ? null : (
            <Button variant="primary" onClick={save} disabled={pending} aria-busy={pending}>
              {e ? (receiptOnly ? "Attach receipt" : "Save") : "Record expense"}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {locked ? (
          <Callout tone="info" title={e!.state === "billed" ? `Billed on ${e!.invoiceNumber ?? "an invoice"}` : "On a draft invoice"}>
            {viewed ? "An expense on an invoice doesn't change." : "An expense on an invoice doesn't change, but you can still attach its receipt."}
          </Callout>
        ) : viewed ? (
          <Callout tone="info" title="You can view this matter">
            Its expenses are changed by somebody who works on it.
          </Callout>
        ) : null}
        <fieldset disabled={locked || !mine || pending} className="flex flex-col gap-4">
          <Field label="Matter">
            {({ id }) => (
              <NativeSelect id={id} value={matterId} onChange={(ev) => setMatterId(ev.target.value)}>
                {options.map((m) => (
                  <option key={m.id} value={m.id}>
                    {matterLabel(m)} ({m.clientName})
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">{({ id }) => <Input id={id} type="date" value={day} onChange={(ev) => setDay(ev.target.value)} required />}</Field>
            <Field label="Type">
              {({ id }) => (
                <NativeSelect id={id} value={type} onChange={(ev) => setType(ev.target.value)}>
                  {choices.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.removed ? `${t.name} (removed)` : t.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          </div>
          <Field label="Description" hint="As the client will read it on the invoice.">
            {({ id, describedBy }) => <Input id={id} value={description} onChange={(ev) => setDescription(ev.target.value)} maxLength={2000} aria-describedby={describedBy} autoFocus={e === null} />}
          </Field>
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <Field label="Quantity">{({ id }) => <Input id={id} value={quantity} onChange={(ev) => setQuantity(ev.target.value)} inputMode="numeric" className="text-right tabular-nums" />}</Field>
            <Field label="Cost each">{({ id }) => <Input id={id} value={unit} onChange={(ev) => setUnit(ev.target.value)} inputMode="decimal" leading="$" className="text-right tabular-nums" />}</Field>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Billing</span>
            <Segmented
              aria-label="Billing"
              value={billable ? "billable" : "non_billable"}
              onValueChange={(v) => setBillable(v === "billable")}
              options={[
                { value: "billable", label: "Bill the client" },
                { value: "non_billable", label: "Firm's cost" },
              ]}
              fill
              size="sm"
            />
          </div>
        </fieldset>
        <div className="flex items-center justify-between rounded-md bg-surface px-3 py-2 text-sm">
          <span className="text-muted">Total</span>
          <span className="font-semibold text-ink tabular-nums">{total === null ? "—" : formatMoney(total)}</span>
        </div>
        {mine ? (
          <Field label={e?.hasReceipt ? "Replace the receipt" : "Receipt"} hint="A PDF up to 4 MB, or a photo." optional>
            {({ id, describedBy }) => (
              <input
                id={id}
                type="file"
                accept={RECEIPT_ACCEPT}
                aria-describedby={describedBy}
                disabled={pending}
                onChange={(ev) => setFile(ev.target.files?.[0] ?? null)}
                className={clsx("text-sm text-ink-2 file:mr-3 file:rounded-md file:border file:border-line-strong file:bg-card file:px-2.5 file:py-1 file:text-sm file:text-ink", FOCUS_RING)}
              />
            )}
          </Field>
        ) : null}
        {e?.hasReceipt ? (
          <a href={`/invoices/expenses/${e.id}/receipt`} target="_blank" rel="noreferrer" className={clsx("inline-flex items-center gap-1.5 text-sm text-cta-ink hover:underline", FOCUS_RING)}>
            <Paperclip aria-hidden className="size-3.5" />
            Open the receipt
          </a>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this expense?"
        description="The expense and its receipt are deleted. This can't be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={remove} disabled={pending}>
              Delete expense
            </Button>
          </>
        }
      />
    </Sheet>
  );
}
