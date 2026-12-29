"use client";

import { formatMoney, RUN_STEP_LABELS, RUN_STEPS, runStep, type RunStep } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { approveInvoice, finalizeInvoice, requestInvoiceApproval, sendInvoice } from "@/app/(paper)/(app)/invoices/actions";
import { formatDay, formatInstantDay } from "@/lib/billing";
import type { BillingRun, RunInvoice } from "@/server/billing/runs";
import { BillingNav } from "./billing-nav";
import { InvoiceStatusBadge } from "./invoice-status-badge";
import { Button, Callout, Checkbox, Dialog, FOCUS_RING, Table, TBody, TD, TH, THead } from "../ui";

const FRAME = "mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-6 md:px-6";
const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;
const DROPPED = "The connection dropped. Reload to see whether it went through.";

const count = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "invoice" : "invoices"}`;
const sum = (of: RunInvoice[]) => of.reduce((cents, i) => cents + i.totalCents, 0);

/** What can be done to an invoice from here, by this person, as it stands. */
const canAsk = (i: RunInvoice) => i.status === "draft" && i.approval === "waiting" && !i.asked && !i.canApprove;
const canApprove = (i: RunInvoice) => i.status === "draft" && i.approval === "waiting" && i.canApprove;
const finalizes = (i: RunInvoice) => i.status === "draft" && i.canFinalize;
const sends = (i: RunInvoice) => i.canSend && !i.sent && !i.queued;

/** Why it shouldn't be finalized and sent from here, if it shouldn't. Finalizing can't be taken back, so it stays a draft. */
function staysFor(i: RunInvoice, emailOn: boolean): string | null {
  if (i.status === "draft" && i.totalCents === 0) return "it comes to $0.00";
  return emailOn && !i.hasRecipient ? "nobody is named under Bill to" : null;
}

type Answer = { ok: true; queued?: boolean } | { ok: false; message: string };
interface Batch {
  doing: string;
  done: number;
  of: number;
}
interface Outcome {
  said: string;
  /** Emails the mail server hasn't taken yet. */
  queued: number;
  failed: { id: string; label: string; message: string }[];
}

/**
 * A billing run: the invoices made together, by what each waits for. The ones ticked are asked about, approved, or
 * finalized and sent one at a time, so one that fails is named here and the rest still go.
 */
export function BillingRunPage({ run, emailOn, timeZone }: { run: BillingRun; emailOn: boolean; timeZone: string }) {
  const router = useRouter();
  const [ticks, setTicks] = useState<ReadonlySet<string>>(new Set());
  const [batch, setBatch] = useState<Batch | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [confirming, setConfirming] = useState(false);
  // One key an invoice, so finalizing it again after a dropped connection uses one number.
  const keys = useRef(new Map<string, string>());

  const canTick = (i: RunInvoice) => canAsk(i) || canApprove(i) || finalizes(i) || (emailOn && sends(i));
  const tickable = run.invoices.filter(canTick);
  const chosen = tickable.filter((i) => ticks.has(i.id));
  const asking = chosen.filter(canAsk);
  const approving = chosen.filter(canApprove);
  const going = chosen.filter((i) => finalizes(i) || (emailOn && sends(i)));
  const staying = going.filter((i) => staysFor(i, emailOn) !== null);
  const will = going.filter((i) => staysFor(i, emailOn) === null);
  const go = !emailOn ? "Finalize" : going.length > 0 && !going.some((i) => i.status === "draft") ? "Send" : "Finalize and send";
  const left = run.invoices.filter((i) => i.left > 0);
  const live = run.invoices.filter((i) => i.status !== "void");

  // Leaving the page stops the batch after the invoice in hand; closing or reloading it asks first.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const busy = batch !== null;
  useEffect(() => {
    if (!busy) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy]);

  const tick = (id: string, on: boolean) =>
    setTicks((t) => {
      const next = new Set(t);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  /** One at a time, in the page's order. What worked is unticked; what didn't stays ticked, with why. */
  const work = async (of: RunInvoice[], doing: string, done: (n: number) => string, each: (i: RunInvoice) => Promise<Answer>) => {
    setOutcome(null);
    const failed: Outcome["failed"] = [];
    let went = 0;
    let queued = 0;
    for (const [n, i] of of.entries()) {
      if (!here.current) return setBatch(null);
      setBatch({ doing, done: n, of: of.length });
      let r: Answer;
      try {
        r = await each(i);
      } catch {
        r = { ok: false, message: DROPPED };
      }
      if (r.ok) {
        tick(i.id, false);
        if (r.queued) queued += 1;
        else went += 1;
      } else failed.push({ id: i.id, label: `${i.clientName} · ${i.matterLabel}`, message: r.message });
    }
    setBatch(null);
    const none = queued ? `${count(queued)} waiting to be emailed` : of.length === 1 ? "That didn't go through" : "None of them went through";
    setOutcome({ said: went ? done(went) : none, queued, failed });
    router.refresh();
  };

  const finalizeAndSend = async (i: RunInvoice): Promise<Answer> => {
    if (i.status === "draft") {
      if (!keys.current.has(i.id)) keys.current.set(i.id, crypto.randomUUID());
      const r = await finalizeInvoice(i.id, keys.current.get(i.id)!, i.version);
      if (!r.ok) return r;
      if (!emailOn) return { ok: true };
      const s = await sendInvoice(i.id, "");
      return s.ok ? { ok: true, queued: !s.sent } : { ok: false, message: `Finalized as ${r.number}, but not sent. ${s.message}` };
    }
    const s = await sendInvoice(i.id, "");
    return s.ok ? { ok: true, queued: !s.sent } : s;
  };

  return (
    <div className={FRAME}>
      <BillingNav current="invoices" seesBilling />
      <Link href="/invoices/runs" className={`self-start text-sm text-ink-2 ${LINK}`}>
        ← Bill clients
      </Link>
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-ink">Work through {formatDay(run.throughDate)}</h2>
        <p className="text-sm text-muted tabular-nums">
          {count(run.invoices.length)} · {formatMoney(sum(live))} · made {formatInstantDay(run.createdAt, timeZone)}
          {run.createdByName ? ` by ${run.createdByName}` : ""}
        </p>
      </div>

      {left.length ? (
        <Callout tone="info" title={left.length === 1 ? "1 matter still has unbilled work from this period" : `${left.length} matters still have unbilled work from this period`}>
          An invoice holds up to 500 lines, and work can be recorded late.{" "}
          <Link href={`/invoices/runs?through=${run.throughDate}`} className={`font-medium underline ${LINK}`}>
            Bill the rest
          </Link>{" "}
          once these drafts are finalized.
        </Callout>
      ) : null}

      {tickable.length ? (
        <div className="sticky top-0 z-[var(--z-sticky)] flex flex-wrap items-center gap-2 border-b border-line bg-paper py-2">
          <p aria-live="polite" className="mr-auto text-sm text-ink-2 tabular-nums">
            {batch ? `${batch.doing} ${batch.done + 1} of ${batch.of}. Keep this page open.` : chosen.length ? `${count(chosen.length)} ticked · ${formatMoney(sum(chosen))}` : "Open each draft to review it, then tick the ones that are right."}
          </p>
          {tickable.some(canAsk) ? (
            <Button disabled={busy || asking.length === 0} onClick={() => work(asking, "Asking about", (n) => `Asked for approval of ${count(n)}.`, (i) => requestInvoiceApproval(i.id, i.version, ""))}>
              Ask for approval{asking.length ? ` (${asking.length})` : ""}
            </Button>
          ) : null}
          {tickable.some(canApprove) ? (
            <Button disabled={busy || approving.length === 0} onClick={() => work(approving, "Approving", (n) => `Approved ${count(n)}.`, (i) => approveInvoice(i.id, i.version))}>
              Approve{approving.length ? ` (${approving.length})` : ""}
            </Button>
          ) : null}
          {tickable.some((i) => finalizes(i) || sends(i)) ? (
            <Button variant="primary" disabled={busy || going.length === 0} onClick={() => setConfirming(true)}>
              {go}
              {going.length ? ` (${going.length})` : ""}
            </Button>
          ) : null}
        </div>
      ) : null}

      <div role="status" className={outcome ? undefined : "sr-only"}>
        {outcome ? (
          <Callout tone={outcome.failed.length ? "danger" : outcome.queued ? "warn" : "ok"} title={outcome.said}>
            {outcome.queued ? <p>The mail server didn&apos;t take {outcome.queued === 1 ? "1 email" : `${outcome.queued.toLocaleString("en-US")} emails`} yet. Spector will try again; each invoice&apos;s history will say how it went.</p> : null}
            {outcome.failed.length ? (
              <ul className="flex flex-col gap-1">
                {outcome.failed.map((f) => (
                  <li key={f.id}>
                    <Link href={`/invoices/${f.id}`} className={`font-medium underline ${LINK}`}>
                      {f.label}
                    </Link>
                    : {f.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </Callout>
        ) : null}
      </div>

      <Table label="Invoices in this run">
        <THead>
          <tr>
            <TH className="w-10">
              {tickable.length ? (
                <Checkbox
                  aria-label="Tick every invoice that needs something"
                  disabled={busy}
                  checked={chosen.length === 0 ? false : chosen.length === tickable.length ? true : "indeterminate"}
                  onCheckedChange={() => setTicks(chosen.length < tickable.length ? new Set(tickable.map((i) => i.id)) : new Set())}
                />
              ) : null}
            </TH>
            <TH>Invoice</TH>
            <TH>Client</TH>
            <TH>Matter</TH>
            <TH>Status</TH>
            <TH align="right">Amount</TH>
          </tr>
        </THead>
        {RUN_STEPS.map((step) => (
          <Step key={step} step={step} invoices={run.invoices.filter((i) => runStep(i) === step)} emailOn={emailOn} busy={busy} ticks={ticks} canTick={canTick} onTick={tick} />
        ))}
      </Table>

      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={will.length ? `${go} ${count(will.length)}?` : "Nothing ticked can go out yet"}
        description={!will.length ? "Open each one to finish it first." : `${formatMoney(sum(will))} in all.${will.some((i) => i.status === "draft") ? " Each draft gets the next invoice number and can't be edited after that. A client's credit is used first." : ""}${emailOn ? " Each client is emailed their own invoice." : " Email isn't set up yet, so nothing is sent."}`}
      >
        <div className="flex flex-col gap-4">
          {staying.length ? (
            <Callout tone="warn" title={`${count(staying.length)} will be left as ${staying.length === 1 ? "it is" : "they are"}`}>
              <ul>
                {staying.map((i) => (
                  <li key={i.id}>
                    {i.clientName} · {i.matterLabel}: {staysFor(i, emailOn)}.
                  </li>
                ))}
              </ul>
            </Callout>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {will.length ? "Cancel" : "Close"}
            </Button>
            {will.length ? (
              <Button
                variant="primary"
                onClick={() => {
                  setConfirming(false);
                  void work(will, go === "Send" ? "Sending" : go === "Finalize" ? "Finalizing" : "Finalizing and sending", (n) => `${go === "Send" ? "Sent" : go === "Finalize" ? "Finalized" : "Finalized and sent"} ${count(n)}.`, finalizeAndSend);
                }}
              >
                {go}
              </Button>
            ) : null}
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function Step({
  step,
  invoices,
  emailOn,
  busy,
  ticks,
  canTick,
  onTick,
}: {
  step: RunStep;
  invoices: RunInvoice[];
  emailOn: boolean;
  busy: boolean;
  ticks: ReadonlySet<string>;
  canTick: (i: RunInvoice) => boolean;
  onTick: (id: string, on: boolean) => void;
}) {
  if (!invoices.length) return null;
  return (
    <TBody>
      <tr>
        <th scope="rowgroup" colSpan={5} className="h-10 border-b border-line px-4 pt-3 text-left text-sm font-semibold text-ink">
          {RUN_STEP_LABELS[step]} <span className="font-normal text-muted tabular-nums">{invoices.length}</span>
        </th>
        <TD numeric className="pt-3 text-muted">
          {step === "closed" ? "" : formatMoney(sum(invoices))}
        </TD>
      </tr>
      {invoices.map((i) => (
        <tr key={i.id}>
          <TD>{canTick(i) ? <Checkbox aria-label={`Tick ${i.number ?? "the draft"} for ${i.matterLabel}`} disabled={busy} checked={ticks.has(i.id)} onCheckedChange={(on) => onTick(i.id, on === true)} /> : null}</TD>
          <TD className="font-medium whitespace-nowrap">
            <Link href={`/invoices/${i.id}`} className={LINK}>
              {i.number ?? "Draft"}
            </Link>
          </TD>
          <TD className="text-ink-2">
            <Link href={`/clients/${i.clientId}`} className={LINK}>
              {i.clientName}
            </Link>
          </TD>
          <TD className="text-ink-2">
            <Link href={`/matters/${i.matterId}`} className={LINK}>
              {i.matterLabel}
            </Link>
          </TD>
          <TD className="py-1.5">
            <InvoiceStatusBadge status={i.displayStatus} daysPastDue={i.daysPastDue} />
            <Needs invoice={i} emailOn={emailOn} />
          </TD>
          <TD numeric className="font-medium">
            {formatMoney(i.totalCents)}
          </TD>
        </tr>
      ))}
    </TBody>
  );
}

/** What stands in an invoice's way, or whether it went out, under its status. */
function Needs({ invoice: i, emailOn }: { invoice: RunInvoice; emailOn: boolean }) {
  const notes = [
    i.returnNote && i.status === "draft" ? `Sent back: ${i.returnNote}` : null,
    i.status === "draft" && !i.hasRecipient ? "Nobody under Bill to" : null,
    emailOn && i.canSend ? (i.sent ? "Sent" : i.queued ? "Email waiting to go" : "Not sent yet") : null,
    i.status === "draft" && i.totalCents === 0 ? "Nothing to charge" : null,
  ].filter(Boolean);
  return notes.length ? <span className="mt-0.5 block text-xs text-muted">{notes.join(" · ")}</span> : null;
}
