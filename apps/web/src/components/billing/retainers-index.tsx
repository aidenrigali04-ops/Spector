"use client";

import { clsx } from "clsx";
import { formatMoney } from "@spector/core";
import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { formatDay } from "@/lib/billing";
import { RETAINER_STATE_LABELS, RETAINER_STATE_TONES, retainerLeftCents, type RetainerRow, type RetainerState } from "@/lib/billing-retainers";
import type { Choice } from "@/server/billing/invoices";
import { PageBody } from "../shell/page-body";
import { Badge, Button, EmptyState, FOCUS_RING, Input, Segmented, Table, TBody, TD, TH, THead } from "../ui";
import { BillingNav } from "./billing-nav";
import { RequestRetainer } from "./request-retainer";
import { PHONE_CUT, PHONE_LINK, PHONE_LIST, PHONE_NAME, PHONE_ROW, RowFacts, WIDE } from "./phone-row";

/*
 * Retainers (M5, Slice 5c): each request, what was asked, what came in and by when. Never a balance: what is left of the
 * money is in the firm's trust account, which Spector doesn't keep.
 */

type Filter = "all" | "open" | "paid" | "canceled";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Waiting" },
  { value: "paid", label: "Paid" },
  { value: "canceled", label: "Canceled" },
];

const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;
export const TRUST_LINE = "Money received goes into your trust account. What is left of it there is in your trust records, not here.";

export function RetainerBadge({ state }: { state: RetainerState }) {
  return <Badge tone={RETAINER_STATE_TONES[state]}>{RETAINER_STATE_LABELS[state]}</Badge>;
}

export function RetainersIndex({ rows, matters, shownAtMost }: { rows: RetainerRow[]; matters: Choice[]; shownAtMost: number }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [text, setText] = useState("");
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter(
    (r) =>
      (filter === "all" || r.status === filter) &&
      words.every((w) => `${r.clientName} ${r.matterName} ${formatMoney(r.amountCents)} ${formatMoney(r.amountCents).replace(/[$,]/g, "")}`.toLowerCase().includes(w)),
  );
  const open = rows.filter((r) => r.status === "open");
  const waitingCents = open.reduce((sum, r) => sum + retainerLeftCents(r), 0);
  const late = open.filter((r) => r.state === "late").length;
  const ask = <RequestRetainer matters={matters} />;

  return (
    <PageBody>
      <BillingNav current="retainers" seesBilling />
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto max-w-2xl text-sm text-muted">
          {waitingCents > 0 ? (
            <span className="text-ink">
              {formatMoney(waitingCents)} to come from {open.length === 1 ? "1 request" : `${open.length} requests`}
              {late > 0 ? `, ${late} late` : ""}.{" "}
            </span>
          ) : null}
          {TRUST_LINE}
        </p>
        {rows.length > 0 ? ask : null}
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No retainer requests yet" action={ask}>
          Ask a client to pay in advance on a matter. They pay from a link, into your trust account.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented aria-label="Show requests" value={filter} onValueChange={setFilter} options={FILTERS} />
            <Input
              type="search"
              aria-label="Search retainer requests"
              placeholder="Client, matter or amount"
              leading={<Search aria-hidden />}
              className="w-full sm:w-64"
              maxLength={200}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          {shown.length === 0 ? (
            <EmptyState
              title="No requests match"
              action={
                <Button
                  onClick={() => {
                    setText("");
                    setFilter("all");
                  }}
                >
                  Show all
                </Button>
              }
            />
          ) : (
            <Table label="Retainer requests" className={PHONE_LIST}>
              <THead>
                <tr>
                  <TH align="right">Asked for</TH>
                  <TH>Status</TH>
                  <TH align="right" className={WIDE}>
                    Received
                  </TH>
                  <TH>Client</TH>
                  <TH className={WIDE}>Matter</TH>
                  <TH className={WIDE}>Pay by</TH>
                  <TH className={WIDE}>Asked</TH>
                </tr>
              </THead>
              <TBody>
                {shown.map((r) => (
                  <tr key={r.id} className={PHONE_ROW}>
                    <TD numeric className="font-medium">
                      <Link href={`/invoices/retainers/${r.id}`} aria-label={`${formatMoney(r.amountCents)} from ${r.clientName}`} className={clsx("text-ink", LINK, PHONE_LINK)}>
                        {formatMoney(r.amountCents)}
                      </Link>
                    </TD>
                    <TD>
                      <RetainerBadge state={r.state} />
                    </TD>
                    <TD numeric className={clsx("text-ink-2", WIDE)}>
                      {r.receivedCents > 0 ? formatMoney(r.receivedCents) : "—"}
                      {r.processingCents > 0 ? <span className="block text-xs text-muted">{formatMoney(r.processingCents)} on its way</span> : null}
                    </TD>
                    <TD className={clsx("text-ink-2", PHONE_NAME)}>
                      <Link href={`/clients/${r.clientId}`} className={clsx(LINK, PHONE_CUT)}>
                        {r.clientName}
                      </Link>
                      <RowFacts of={[r.status === "open" && `by ${formatDay(r.dueOn)}`, r.matterName]} />
                    </TD>
                    <TD className={clsx("text-ink-2", WIDE)}>
                      <Link href={`/matters/${r.matterId}`} className={LINK}>
                        {r.matterName}
                      </Link>
                    </TD>
                    <TD className={clsx("whitespace-nowrap text-ink-2", WIDE)}>{r.status === "open" ? formatDay(r.dueOn) : "—"}</TD>
                    <TD className={clsx("whitespace-nowrap text-ink-2", WIDE)}>{formatDay(r.askedOn)}</TD>
                  </tr>
                ))}
              </TBody>
            </Table>
          )}
          <p aria-live="polite" className="text-sm text-muted tabular-nums">
            {shown.length === rows.length ? (rows.length === 1 ? "1 request" : `${rows.length} requests`) : `${shown.length} of ${rows.length} requests`}
            {rows.length >= shownAtMost ? `. These are the newest ${shownAtMost}.` : ""}
          </p>
        </>
      )}
    </PageBody>
  );
}
