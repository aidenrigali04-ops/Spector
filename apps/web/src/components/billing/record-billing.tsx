"use client";

import { DEFAULT_INVOICE_QUERY, formatMoney, invoiceQueryToParams } from "@spector/core";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatDay } from "@/lib/billing";
import type { RecordBilling as Loaded } from "@/server/billing/record";
import { Section } from "../crm/record-frame";
import { FOCUS_RING, Skeleton } from "../ui";
import { InvoiceStatusBadge } from "./invoice-status-badge";
import { BudgetFigure } from "./matter-budget";
import { RequestRetainer } from "./request-retainer";
import { RetainerBadge } from "./retainers-index";

/*
 * The Billing section of a client's or a matter's record (M5, Slice 5b), as QuickBooks shows a customer: what is due and
 * how much of it is late, what isn't billed yet, the client's credit, a matter's fee budget, retainer requests still
 * waiting, and the newest invoices. It reads its own data, so the record's loaders don't wait for it. It can set the
 * budget and ask for a retainer. Someone who doesn't see billing has no such section.
 */

type State = { key: string; result: Loaded | "failed" | null };

/** Reads in flight, by what the server sent, as the section can mount twice: a refreshed record gets a read of its own. */
const reads = new Map<object, Promise<Loaded | null>>();
/** Whether this person's last record had the section: until it has loaded, that decides whether its place is kept. */
let had = false;

function readRecordBilling(kind: "client" | "matter", id: string, record: object): Promise<Loaded | null> {
  const held = reads.get(record);
  if (held) return held;
  const read = fetch(`/api/billing/records/${kind}/${id}`).then((res) => (res.ok ? (res.json() as Promise<Loaded | null>) : Promise.reject(new Error(String(res.status)))));
  const done = () => {
    reads.delete(record);
  };
  read.then(done, done);
  reads.set(record, read);
  return read;
}

const LINK = `rounded-sm py-0.5 underline-offset-[3px] hover:underline ${FOCUS_RING}`;

/**
 * `record` is the record as the server last sent it. Each refresh of the page sends a new one, and then this reads again:
 * new fee terms change what isn't billed yet.
 */
export function RecordBilling({ kind, id, record }: { kind: "client" | "matter"; id: string; record: object }) {
  const key = `${kind}:${id}`;
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    let live = true;
    readRecordBilling(kind, id, record).then(
      (result) => {
        had = result !== null;
        if (live) setState({ key, result });
      },
      (err: unknown) => {
        console.error("[spector] Could not read a record's billing", err);
        if (live) setState((now) => (now?.key === key && now.result !== "failed" ? now : { key, result: "failed" }));
      },
    );
    return () => {
      live = false;
    };
  }, [kind, id, key, record]);

  const loading = state?.key !== key;
  const result = loading ? null : state.result;
  if (!result && !(loading && had)) return null;
  const all = `/invoices?${invoiceQueryToParams({ ...DEFAULT_INVOICE_QUERY, ...(kind === "client" ? { clientId: id } : { matterId: id }) })}`;

  return (
    <Section title="Billing" count={result && result !== "failed" ? result.invoiceCount : undefined}>
      {result === null ? (
        <div aria-hidden className="flex flex-col gap-2.5 py-1">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      ) : result === "failed" ? (
        <p className="text-sm text-muted">Could not load billing.</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
            <Figure label="Amount due" cents={result.dueCents} strong />
            {result.overdueCents ? <Figure label={`Overdue, ${result.overdueCount} ${result.overdueCount === 1 ? "invoice" : "invoices"}`} cents={result.overdueCents} danger /> : null}
            {result.unbilledCents === null ? null : <Figure label="Not billed yet" cents={result.unbilledCents} />}
            {result.creditCents ? <Figure label="Client's credit" cents={result.creditCents} /> : null}
          </dl>
          {result.budget ? <BudgetFigure matterId={id} budget={result.budget} /> : null}
          {result.retainers?.length || result.canAskRetainer ? (
            <div className="flex flex-col items-start gap-1">
              {result.retainers?.length ? (
                <ul aria-label="Retainer requests" className="flex w-full flex-col">
                  {result.retainers.map((r) => (
                    <li key={r.id} className="py-1">
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <Link href={`/invoices/retainers/${r.id}`} className={`truncate font-medium text-ink hover:text-cta-ink ${LINK}`}>
                          Retainer request
                        </Link>
                        <RetainerBadge state={r.state} />
                        <span className="ml-auto shrink-0 text-ink tabular-nums">{formatMoney(r.amountCents)}</span>
                      </span>
                      <p className="truncate text-xs text-muted">
                        Pay by {formatDay(r.dueOn)}
                        {r.receivedCents > 0 ? ` · ${formatMoney(r.receivedCents)} received` : null}
                        {kind === "client" ? ` · ${r.matterName}` : null}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null}
              {result.canAskRetainer ? <RequestRetainer matterId={id} size="sm" variant="secondary" /> : null}
            </div>
          ) : null}
          {result.invoices.length ? (
            <ul className="flex flex-col">
              {result.invoices.map((i) => (
                <li key={i.id} className="py-1">
                  <span className="flex min-w-0 items-center gap-2 text-sm">
                    <Link href={`/invoices/${i.id}`} className={`truncate font-medium text-ink hover:text-cta-ink ${LINK}`}>
                      {i.number ?? "Draft invoice"}
                    </Link>
                    {i.number ? <InvoiceStatusBadge status={i.status} daysPastDue={i.daysPastDue} /> : null}
                    <span className="ml-auto shrink-0 text-ink tabular-nums">{formatMoney(i.totalCents)}</span>
                  </span>
                  <p className="truncate text-xs text-muted">
                    {i.number ? "Issued" : "Started"} {formatDay(i.on)}
                    {kind === "client" ? ` · ${i.matterName}` : null}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No invoices yet.</p>
          )}
          {result.invoiceCount ? (
            <Link href={all} className={`self-start text-sm text-cta-ink ${LINK}`}>
              See all
            </Link>
          ) : null}
        </div>
      )}
    </Section>
  );
}

function Figure({ label, cents, strong = false, danger = false }: { label: string; cents: number; strong?: boolean; danger?: boolean }) {
  return (
    <>
      <dt className={danger ? "text-danger" : "text-ink-2"}>{label}</dt>
      <dd className={`text-right tabular-nums ${danger ? "text-danger" : "text-ink"} ${strong ? "font-semibold" : ""}`}>{formatMoney(cents)}</dd>
    </>
  );
}
