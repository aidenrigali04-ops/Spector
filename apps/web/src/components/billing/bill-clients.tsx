"use client";

import { formatHours, formatMoney, parseMoney, RUN_MATTERS_MAX } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createBillingRun } from "@/app/(paper)/(app)/invoices/run-actions";
import { formatDay, formatInstantDay } from "@/lib/billing";
import type { PastRun, RunCandidate } from "@/server/billing/runs";
import { BillingNav } from "./billing-nav";
import { Button, Callout, Checkbox, EmptyState, FOCUS_RING, Input, Select, Table, TBody, TD, TH, THead } from "../ui";

const FRAME = "mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-6 md:px-6";
const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;
const ALL = "all";
const NONE = "none";

const FEE_NOTES: Partial<Record<NonNullable<RunCandidate["feeTerms"]>, string>> = {
  flat_fee: "Flat fee: expenses only",
  contingency: "Contingency: expenses only",
  pro_bono: "Pro bono: expenses only",
};
const totalOf = (c: RunCandidate) => c.timeCents + c.expenseCents;
const matters = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "matter" : "matters"}`;
const drafts = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "draft" : "drafts"}`;

/** What someone filters by, each value once, by name. */
function choices(of: { id: string | null; name: string | null }[], all: string, none?: string) {
  const named = new Map<string, string>();
  for (const { id, name } of of) if (id && name) named.set(id, name);
  return [
    { value: ALL, label: all },
    ...[...named].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)),
    ...(none && of.some((o) => !o.id) ? [{ value: NONE, label: none }] : []),
  ];
}
const fits = (chosen: string, id: string | null) => chosen === ALL || (chosen === NONE ? id === null : id === chosen);

/**
 * Bill clients: every matter with unbilled work up to a day, to tick and make into drafts at once. A matter that has a
 * draft already, or nothing to charge, starts unticked. What a filter hides is not billed.
 */
export function BillClients({ through, today, candidates, runs, timeZone }: { through: string; today: string; candidates: RunCandidate[]; runs: PastRun[]; timeZone: string }) {
  const router = useRouter();
  const [day, setDay] = useState(through);
  const [client, setClient] = useState(ALL);
  const [lead, setLead] = useState(ALL);
  const [area, setArea] = useState(ALL);
  const [least, setLeast] = useState("");
  // Only what someone changed: everything else follows the rule above, also after the day changes.
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  // One key for one choice of day and matters, so a double click or a retry makes one run, and another choice another.
  const asked = useRef({ key: "", what: "" });
  const [error, setError] = useState<string | null>(null);
  const [creating, create] = useTransition();
  const [loading, load] = useTransition();

  // The day applies once it is whole: typing a year passes through 0002, 0020 and 0202.
  const valid = /^20\d{2}-\d{2}-\d{2}$/.test(day) && day <= today;
  useEffect(() => {
    if (!valid || day === through) return;
    const timer = setTimeout(() => load(() => router.replace(`/invoices/runs?through=${day}`)), 400);
    return () => clearTimeout(timer);
  }, [day, through, valid, router]);

  const floor = least.trim() === "" ? 0 : parseMoney(least);
  const shown = candidates.filter((c) => fits(client, c.clientId) && fits(lead, c.leadId) && fits(area, c.practiceArea) && (floor === null || totalOf(c) >= floor));
  const ticked = (c: RunCandidate) => ticks[c.matterId] ?? (c.draftId === null && totalOf(c) > 0);
  const chosen = shown.filter(ticked);
  const total = chosen.reduce((sum, c) => sum + totalOf(c), 0);
  const tooMany = chosen.length > RUN_MATTERS_MAX;
  const waiting = loading || (valid && day !== through);
  const tickAll = (on: boolean) => setTicks((t) => ({ ...t, ...Object.fromEntries(shown.map((c) => [c.matterId, on])) }));

  const submit = () => {
    setError(null);
    create(async () => {
      const matterIds = chosen.map((c) => c.matterId).sort();
      const what = [through, ...matterIds].join(" ");
      if (asked.current.what !== what) asked.current = { key: crypto.randomUUID(), what };
      try {
        const r = await createBillingRun({ key: asked.current.key, through, matters: matterIds });
        if (!r.ok) return setError(r.message);
        asked.current = { key: "", what: "" };
        router.push(`/invoices/runs/${r.id}`);
      } catch {
        setError("The connection dropped before Spector answered. Press the button again: the drafts are never made twice.");
      }
    });
  };

  return (
    <div className={FRAME}>
      <BillingNav current="invoices" seesBilling />
      <Link href="/invoices" className={`self-start text-sm text-ink-2 ${LINK}`}>
        ← Invoices
      </Link>
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-ink">Bill clients</h2>
        <p className="text-sm text-muted">Each matter you tick gets a draft invoice with its unbilled work up to the day you choose. Nothing is sent until you review it.</p>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex w-full flex-col gap-1 text-sm font-medium text-ink sm:w-44">
          Work through
          <Input type="date" value={day} max={today} invalid={day !== "" && !valid} aria-describedby={day !== "" && !valid ? "run-day-error" : undefined} onChange={(e) => setDay(e.target.value)} />
        </label>
        <Select aria-label="Client" className="w-full sm:w-44" value={client} onValueChange={setClient} options={choices(candidates.map((c) => ({ id: c.clientId, name: c.clientName })), "All clients")} />
        <Select aria-label="Lead attorney" className="w-full sm:w-44" value={lead} onValueChange={setLead} options={choices(candidates.map((c) => ({ id: c.leadId, name: c.leadName })), "All lead attorneys", "No lead attorney")} />
        <Select aria-label="Practice area" className="w-full sm:w-44" value={area} onValueChange={setArea} options={choices(candidates.map((c) => ({ id: c.practiceArea, name: c.practiceArea })), "All practice areas", "No practice area")} />
        <Input aria-label="Smallest amount" className="w-full sm:w-36" inputMode="decimal" placeholder="At least $0.00" value={least} invalid={floor === null} aria-describedby={floor === null ? "run-least-error" : undefined} onChange={(e) => setLeast(e.target.value)} />
      </div>
      {day !== "" && !valid ? (
        <p id="run-day-error" className="text-sm text-danger">
          Choose today or an earlier day.
        </p>
      ) : null}
      {floor === null ? (
        <p id="run-least-error" className="text-sm text-danger">
          Enter an amount, like 250.00.
        </p>
      ) : null}

      {candidates.length === 0 ? (
        <EmptyState title={`No unbilled work through ${formatDay(through)}`} action={through < today ? <Button onClick={() => setDay(today)}>Show work through today</Button> : undefined}>
          {through < today ? "Choose a later day, or record time and expenses first." : "Record time and expenses first."}
        </EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState
          title="No matters match"
          action={
            <Button
              onClick={() => {
                setClient(ALL);
                setLead(ALL);
                setArea(ALL);
                setLeast("");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <>
          <div className={waiting ? "opacity-60 transition-opacity" : undefined} aria-busy={waiting}>
            <Table label="Matters with unbilled work">
              <THead>
                <tr>
                  <TH className="w-10">
                    <Checkbox aria-label="Tick every matter shown" checked={chosen.length === 0 ? false : chosen.length === shown.length ? true : "indeterminate"} onCheckedChange={() => tickAll(chosen.length < shown.length)} />
                  </TH>
                  <TH>Matter</TH>
                  <TH>Client</TH>
                  <TH>Lead</TH>
                  <TH>Oldest</TH>
                  <TH align="right">Hours</TH>
                  <TH align="right">Time</TH>
                  <TH align="right">Expenses</TH>
                  <TH align="right">Total</TH>
                </tr>
              </THead>
              <TBody>
                {shown.map((c) => (
                  <tr key={c.matterId}>
                    <TD>
                      <Checkbox aria-label={`Bill ${c.matterLabel}`} checked={ticked(c)} onCheckedChange={(on) => setTicks((t) => ({ ...t, [c.matterId]: on === true }))} />
                    </TD>
                    <TD className="py-1 font-medium">
                      <Link href={`/matters/${c.matterId}`} className={`inline-flex min-h-6 items-center ${LINK}`}>
                        {c.matterLabel}
                      </Link>
                      <Notes candidate={c} />
                    </TD>
                    <TD className="text-ink-2">{c.clientName}</TD>
                    <TD className="text-ink-2">{c.leadName ?? "—"}</TD>
                    <TD className="whitespace-nowrap text-ink-2">{formatDay(c.oldest)}</TD>
                    <TD numeric>{c.minutes ? formatHours(c.minutes) : "—"}</TD>
                    <TD numeric>{c.minutes ? formatMoney(c.timeCents) : "—"}</TD>
                    <TD numeric>{c.expenseCents ? formatMoney(c.expenseCents) : "—"}</TD>
                    <TD numeric className="font-medium">
                      {formatMoney(totalOf(c))}
                    </TD>
                  </tr>
                ))}
              </TBody>
            </Table>
          </div>
          {error ? <Callout tone="danger">{error}</Callout> : null}
          <div className="flex flex-wrap items-center gap-3">
            <p aria-live="polite" className="mr-auto text-sm text-ink-2 tabular-nums">
              {tooMany ? `A run bills up to ${RUN_MATTERS_MAX} matters. Untick ${chosen.length - RUN_MATTERS_MAX}, or filter the list.` : `${matters(chosen.length)} ticked · ${formatMoney(total)}`}
            </p>
            <Button variant="primary" disabled={creating || waiting || !valid || floor === null || chosen.length === 0 || tooMany} onClick={submit}>
              {creating ? "Creating drafts…" : chosen.length ? `Create ${drafts(chosen.length)}` : "Create drafts"}
            </Button>
          </div>
        </>
      )}

      <PastRuns runs={runs} timeZone={timeZone} />
    </div>
  );
}

/** Why a matter bills less than all its work, or starts unticked. */
function Notes({ candidate: c }: { candidate: RunCandidate }) {
  const notes = [c.feeTerms && !c.billsTime ? FEE_NOTES[c.feeTerms] : null, c.closed ? "Closed matter" : null].filter(Boolean).join(" · ");
  if (!notes && !c.draftId) return null;
  return (
    <span className="block text-xs font-normal text-muted">
      {c.draftId ? (
        <Link href={`/invoices/${c.draftId}`} className={`inline-flex min-h-6 items-center underline ${LINK}`}>
          Has a draft already
        </Link>
      ) : null}
      {c.draftId && notes ? " · " : ""}
      {notes}
    </span>
  );
}

function PastRuns({ runs, timeZone }: { runs: PastRun[]; timeZone: string }) {
  if (!runs.length) return null;
  return (
    <section aria-labelledby="past-runs" className="mt-4 flex flex-col gap-2">
      <h2 id="past-runs" className="text-base font-semibold text-ink">
        Past runs
      </h2>
      <Table label="Past runs">
        <THead>
          <tr>
            <TH>Work through</TH>
            <TH>Made</TH>
            <TH>By</TH>
            <TH align="right">Invoices</TH>
            <TH align="right">Still drafts</TH>
            <TH align="right">Total</TH>
          </tr>
        </THead>
        <TBody>
          {runs.map((r) => (
            <tr key={r.id}>
              <TD className="font-medium whitespace-nowrap">
                <Link href={`/invoices/runs/${r.id}`} className={LINK}>
                  {formatDay(r.throughDate)}
                </Link>
              </TD>
              <TD className="whitespace-nowrap text-ink-2">{formatInstantDay(r.createdAt, timeZone)}</TD>
              <TD className="text-ink-2">{r.createdByName ?? "—"}</TD>
              <TD numeric>{r.invoices.toLocaleString("en-US")}</TD>
              <TD numeric>{r.drafts ? r.drafts.toLocaleString("en-US") : "—"}</TD>
              <TD numeric className="font-medium">
                {formatMoney(r.totalCents)}
              </TD>
            </tr>
          ))}
        </TBody>
      </Table>
    </section>
  );
}
