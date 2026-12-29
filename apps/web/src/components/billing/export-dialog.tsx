"use client";

import { Download } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { exportBilling, type BillingExportAsk } from "@/app/(paper)/(app)/invoices/export-actions";
import { saveFile } from "@/lib/save-file";
import { useShell } from "../shell/shell-context";
import { Button, Dialog, DialogClose, Field, Input, Radios } from "../ui";

/*
 * Export, on each of billing's lists (M5, Slice 5b): the invoices as the page has filtered them, or time, expenses or
 * payments between two days. The file downloads at once, and the toast says how many rows it holds.
 */

const NOUN = { invoices: ["invoice", "invoices"], time: ["time entry", "time entries"], expenses: ["expense", "expenses"], payments: ["payment", "payments"] } as const;
const FORMATS = [
  { value: "csv", label: "CSV", hint: "Opens in any spreadsheet app" },
  { value: "xlsx", label: "Excel", hint: "An .xlsx workbook, with dates and amounts Excel can sort and add up" },
];
const TYPE = { csv: "text/csv;charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } as const;

export type ExportOf =
  | { list: "invoices"; params: string; count: number }
  | { list: "time" | "expenses" | "payments"; today: string; everyone: boolean; from?: string; to?: string };

/** The Export button, and the dialog it opens. */
export function ExportButton({ of, size }: { of: ExportOf; size?: "sm" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size={size} onClick={() => setOpen(true)}>
        <Download aria-hidden />
        Export
      </Button>
      {open ? <ExportDialog of={of} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ExportDialog({ of, onClose }: { of: ExportOf; onClose: () => void }) {
  const { notify } = useShell();
  const [format, setFormat] = useState<"csv" | "xlsx">("csv");
  // This month to today, unless the page shows days of its own.
  const [from, setFrom] = useState(of.list === "invoices" ? "" : (of.from ?? `${of.today.slice(0, 7)}-01`));
  const [to, setTo] = useState(of.list === "invoices" ? "" : (of.to ?? of.today));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const formId = useId();
  const errorId = useId();
  const [one, many] = NOUN[of.list];
  const say = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

  const run = () =>
    start(async () => {
      setError(null);
      const ask: BillingExportAsk = of.list === "invoices" ? { list: of.list, format, params: of.params } : { list: of.list, format, from, to, everyone: of.everyone };
      const done = await exportBilling(ask).catch(() => ({ ok: false as const, message: "Couldn't reach Spector. Check your connection and try again." }));
      if (!done.ok) return setError(done.message);
      saveFile(done.name, done.content, TYPE[format]);
      onClose();
      notify(`Exported ${say(done.count)}`);
    });

  const what =
    of.list === "invoices"
      ? of.count
        ? `The ${say(of.count)} this list shows, on every page, in its order.`
        : "This list shows no invoices: the file will hold only the columns' names."
      : of.list === "payments"
        ? "Every payment between two days, by the day it was received."
        : `${of.everyone ? "Everyone's" : "Your"} ${of.list} between two days.`;

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? null : onClose())}
      title={`Export ${of.list}`}
      description={what}
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            Export
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        aria-describedby={error ? errorId : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        {of.list === "invoices" ? null : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="From">{({ id }) => <Input id={id} type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />}</Field>
            <Field label="To">{({ id }) => <Input id={id} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />}</Field>
          </div>
        )}
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink">Format</legend>
          <Radios aria-label="Format" value={format} onValueChange={(v) => setFormat(v as "csv" | "xlsx")} options={FORMATS} />
        </fieldset>
        {error ? (
          <p id={errorId} role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
