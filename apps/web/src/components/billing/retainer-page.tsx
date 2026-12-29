"use client";

import { formatMoney, paymentMethodLabel } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cancelRetainer, recordRetainerPayment, retainerPayLink } from "@/app/(paper)/(app)/invoices/retainers/actions";
import { formatDay, formatInstant } from "@/lib/billing";
import { paymentLabel } from "@/lib/billing-pay";
import { retainerEventText, retainerLeftCents, type RetainerDetail } from "@/lib/billing-retainers";
import { PageBody } from "../shell/page-body";
import { Callout, FOCUS_RING, Table, TBody, TD, TH, THead } from "../ui";
import { ActionDialog } from "./action-dialog";
import { PayLinkButtons, PaymentStatusBadge, RecordPayment } from "./invoice-payments";
import { SendRetainer } from "./request-retainer";
import { RetainerBadge, TRUST_LINE } from "./retainers-index";

const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;

/** One retainer request: what was asked, what came in, what can be done with it, and what has happened to it. */
export function RetainerPage({ retainer: r, today, payPath, emailOn, readOnly = false }: { retainer: RetainerDetail; today: string; payPath: string; emailOn: boolean; readOnly?: boolean }) {
  const router = useRouter();
  const left = retainerLeftCents(r);
  const payable = !readOnly && r.status === "open" && left > 0;
  const shown = r.payments.filter((p) => p.status !== "requires_payment_method");
  return (
    <PageBody>
      <div className="flex flex-col gap-3">
        <Link href="/invoices/retainers" className={`self-start text-sm text-ink-2 ${LINK}`}>
          ← Retainers
        </Link>
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="mr-auto flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-3xl font-semibold text-ink tabular-nums">{formatMoney(r.amountCents)}</p>
              <RetainerBadge state={r.state} />
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
              <span>Retainer request</span>
              <span aria-hidden>·</span>
              <Link href={`/clients/${r.clientId}`} className={LINK}>
                {r.clientName}
              </Link>
              <span aria-hidden>·</span>
              <Link href={`/matters/${r.matterId}`} className={LINK}>
                {r.matterName}
              </Link>
            </div>
          </div>
          {payable ? <SendRetainer retainer={r} emailOn={emailOn} payPath={payPath} /> : null}
          {!readOnly && r.status === "open" && r.processingCents === 0 ? (
            <ActionDialog
              label="Cancel request"
              triggerVariant="danger"
              title="Cancel this request?"
              description={`The client can no longer pay from its link.${r.receivedCents > 0 ? ` The ${formatMoney(r.receivedCents)} already received stays recorded in trust.` : ""} This can't be undone.`}
              confirm="Cancel request"
              confirmVariant="destructive"
              run={async () => {
                const done = await cancelRetainer(r.id);
                if (done.ok) router.refresh();
                return done;
              }}
            />
          ) : null}
        </div>
        {emailOn && r.emailWaiting ? (
          <Callout tone="warn" title="An email about this request hasn't gone out yet">
            The mail server didn&apos;t take it. Spector tries three times in all, and the timeline below says how it went.
          </Callout>
        ) : null}
      </div>

      <section aria-labelledby="retainer-summary" className="flex flex-col gap-3">
        <h2 id="retainer-summary" className="text-base font-semibold text-ink">
          Summary
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[8rem_1fr]">
          <Term label="Asked">{formatDay(r.askedOn)}</Term>
          <Term label="Pay by">{formatDay(r.dueOn)}</Term>
          <Term label="Sent to">
            {r.recipients.length ? (
              r.recipients.map((p) => (
                <p key={p.email} className="break-words">
                  {p.name ? `${p.name} <${p.email}>` : p.email}
                </p>
              ))
            ) : (
              <span className="text-muted">Nobody by email</span>
            )}
          </Term>
          {r.note ? (
            <Term label="Note to the client">
              <p className="whitespace-pre-line">{r.note}</p>
            </Term>
          ) : null}
        </dl>
        <dl className="flex w-full max-w-xs flex-col gap-1.5 text-sm">
          <Sum label="Asked for" cents={r.amountCents} />
          <Sum label="Received into trust" cents={r.receivedCents} />
          {r.processingCents > 0 ? <Sum label="On its way" cents={r.processingCents} /> : null}
          {r.status === "open" ? <Sum label="Left to pay" cents={left} strong /> : null}
        </dl>
        <p className="text-sm text-muted">{TRUST_LINE}</p>
      </section>

      <section aria-labelledby="retainer-payments" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="retainer-payments" className="mr-auto text-base font-semibold text-ink">
            Payments
          </h2>
          {payable ? (
            <>
              <PayLinkButtons path={payPath} makeLink={() => retainerPayLink(r.id)} />
              <RecordPayment
                dueCents={left}
                description={`Retainer · ${r.clientName} · ${formatMoney(left)} left to pay`}
                today={today}
                intoTrust
                onRecord={(key, p) =>
                  p.method === "trust_transfer" ? Promise.resolve({ ok: false, message: "A retainer comes from the client." }) : recordRetainerPayment(r.id, key, { method: p.method, amountCents: p.amountCents, receivedOn: p.receivedOn, reference: p.reference })
                }
              />
            </>
          ) : null}
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-muted">No payments yet.</p>
        ) : (
          <Table label="Payments">
            <THead>
              <tr>
                <TH>Date</TH>
                <TH>Method</TH>
                <TH>Status</TH>
                <TH align="right">Amount</TH>
              </tr>
            </THead>
            <TBody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <TD className="whitespace-nowrap text-ink-2">{formatDay(p.receivedOn)}</TD>
                  <TD className="py-2">
                    <p className="text-ink">{paymentLabel(p, paymentMethodLabel)}</p>
                    {p.feeCents > 0 ? <p className="text-xs text-muted">Card fee {formatMoney(p.feeCents)}, from operating</p> : null}
                    {p.status === "failed" && p.failureMessage ? <p className="text-xs text-danger">{p.failureMessage}</p> : null}
                    {p.status === "processing" && p.settlesOn ? <p className="text-xs text-muted">Arrives by {formatDay(p.settlesOn)}</p> : null}
                  </TD>
                  <TD>
                    <PaymentStatusBadge payment={p} />
                  </TD>
                  <TD numeric>{formatMoney(p.amountCents)}</TD>
                </tr>
              ))}
            </TBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="retainer-timeline" className="flex flex-col gap-3">
        <h2 id="retainer-timeline" className="text-base font-semibold text-ink">
          Timeline
        </h2>
        <ol className="flex flex-col gap-2 text-sm">
          {r.events.map((event, i) => (
            <li key={i} className="flex flex-wrap gap-x-3 gap-y-0.5">
              <time dateTime={event.at} className="w-44 shrink-0 text-muted tabular-nums">
                {formatInstant(event.at, r.timeZone)}
              </time>
              <span className="min-w-0 break-words text-ink">{retainerEventText(event)}</span>
            </li>
          ))}
        </ol>
      </section>
    </PageBody>
  );
}

function Term({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </>
  );
}

function Sum({ label, cents, strong = false }: { label: string; cents: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-6 ${strong ? "font-semibold text-ink" : "text-ink-2"}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatMoney(cents)}</dd>
    </div>
  );
}
