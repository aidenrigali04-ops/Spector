import { AlarmClock, CircleCheck, Plus, Send, Sparkles, type LucideIcon } from "lucide-react";
import { INVOICE, PAYMENTS, TIME_ENTRIES, type PaymentStatus } from "./sample-data";
import {
  Avatar,
  DataTable,
  InertButton,
  ListRow,
  ModuleScreen,
  PageHeader,
  Panel,
  StatusTag,
  type Column,
  type Tone,
} from "./shared";

type Entry = (typeof TIME_ENTRIES)[number];

const ENTRY_COLUMNS: Column<Entry>[] = [
  { header: "Date", cell: (e) => <span className="whitespace-nowrap">{e.date}</span> },
  {
    header: "Who",
    cell: (e) => (
      <span className="flex items-center gap-2 whitespace-nowrap">
        <Avatar person={e.who} className="size-6" />
        {e.who.name}
      </span>
    ),
  },
  {
    header: "Work",
    cell: (e) => (
      <span className="flex flex-col gap-1">
        <span>{e.description}</span>
        <span className="text-xs text-muted">
          {e.matter} · Drafted from: {e.from}
        </span>
      </span>
    ),
  },
  { header: "Hours", className: "text-right tabular-nums", cell: (e) => e.hours },
  {
    header: "Status",
    cell: (e) =>
      e.approved ? (
        <StatusTag tone="good" icon={CircleCheck} label="Approved" className="-my-0.5" />
      ) : (
        <StatusTag tone="neutral" icon={Sparkles} label="Suggested" className="-my-0.5" />
      ),
  },
  {
    // The row's action, right-aligned on the row's first line (a 32px button on a 20px line: -6px above and below).
    header: "Action",
    className: "w-px text-right whitespace-nowrap",
    cell: (e) =>
      e.approved ? null : (
        <InertButton size="sm" className="-my-1.5">
          Approve
        </InertButton>
      ),
  },
];

const PAYMENT: Record<PaymentStatus, { label: string; icon: LucideIcon; tone: Tone }> = {
  paid: { label: "Paid", icon: CircleCheck, tone: "good" },
  sent: { label: "Sent, not paid", icon: Send, tone: "progress" },
  overdue: { label: "Overdue", icon: AlarmClock, tone: "problem" },
};

/** Invoicing: time entries drafted from work for approval, an invoice with its lines, and payments. */
export function InvoicingScreen() {
  return (
    <ModuleScreen>
      <PageHeader
        purpose="Approve time, send invoices and see what each client has paid."
        action="New invoice"
        icon={Plus}
      />

      <Panel
        title="Time entries"
        description="Drafted from the work log. Each one is billed only after its lawyer approves it."
      >
        <DataTable
          caption="Time entries"
          columns={ENTRY_COLUMNS}
          rows={TIME_ENTRIES}
          rowKey={(e) => `${e.date}-${e.description}`}
          minWidth="min-w-[720px]"
        />
      </Panel>

      <div className="grid gap-6 @4xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel
          title={`Invoice ${INVOICE.number}`}
          description={`${INVOICE.client} · ${INVOICE.matter} · Issued ${INVOICE.issued} · Due ${INVOICE.due}`}
          actions={<StatusTag tone="progress" icon={Send} label="Sent, not paid" />}
        >
          <div className="flex flex-col gap-4">
            <ul className="flex flex-col">
              {INVOICE.lines.map((l) => (
                <li
                  key={l.item}
                  className="flex items-baseline justify-between gap-4 border-b border-line py-3 text-sm first:pt-0"
                >
                  <span className="min-w-0">{l.item}</span>
                  <span className="shrink-0 tabular-nums">{l.amount}</span>
                </li>
              ))}
              <li className="flex items-baseline justify-between gap-4 py-3 text-base font-medium">
                <span>Total</span>
                <span className="tabular-nums">{INVOICE.total}</span>
              </li>
            </ul>
            <div className="flex flex-wrap gap-2">
              <InertButton size="sm">Copy payment link</InertButton>
              <InertButton size="sm" variant="ghost">
                Send a reminder
              </InertButton>
            </div>
          </div>
        </Panel>

        <Panel title="Payments" description="Payments run on a test provider.">
          <ul className="flex flex-col">
            {PAYMENTS.map((p) => {
              const s = PAYMENT[p.status];
              return (
                <ListRow
                  key={p.number}
                  title={`${p.number} · ${p.client}`}
                  detail={`${p.amount} · ${p.note}`}
                  trail={<StatusTag tone={s.tone} icon={s.icon} label={s.label} />}
                  className="flex-wrap"
                />
              );
            })}
          </ul>
        </Panel>
      </div>
    </ModuleScreen>
  );
}
