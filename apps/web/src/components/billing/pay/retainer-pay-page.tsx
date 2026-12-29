"use client";

import { formatMoney, paymentMethodLabel } from "@spector/core";
import { CircleCheck } from "lucide-react";
import { useEffect } from "react";
import { payPageOpened } from "@/app/(paper)/(pay)/pay/[token]/actions";
import { formatDay, formatInstant } from "@/lib/billing";
import type { Letterhead } from "@/lib/billing-letterhead";
import { paymentLabel } from "@/lib/billing-pay";
import type { RetainerPayView } from "@/lib/billing-retainers";
import { Card } from "../../ui";
import { PayPageFirm, PayPageFrom } from "./letterhead";
import { OfflinePanel, OtherWays, PayPanel, ProcessingPanel, Sum, TestModeBanner } from "./pay-page";

/*
 * The page a client pays a retainer from (M5, Slice 5c): the invoice's page without an invoice. It says whose money it
 * is and where it is kept. The client pays exactly what was asked: a card's fee is the firm's. The way to pay by
 * check or wire is the firm's trust instructions, never the ones for invoices, which name its operating account.
 */
export function RetainerPayPage({ token, view, letterhead, online }: { token: string; view: RetainerPayView; letterhead: Letterhead | null; online: boolean }) {
  useEffect(() => {
    void payPageOpened(token);
  }, [token]);

  const processing = view.payments.filter((p) => p.status === "processing");
  const processingCents = processing.reduce((sum, p) => sum + p.amountCents, 0);
  const received = view.payments.filter((p) => p.status === "succeeded");
  const paid = view.status === "paid";
  return (
    <>
      {online ? <TestModeBanner /> : null}
      <main className="mx-auto grid w-full max-w-[1040px] flex-1 grid-cols-1 gap-8 px-4 py-8 md:grid-cols-[minmax(0,1fr)_400px] md:grid-rows-[auto_1fr] md:gap-y-6 md:px-6 md:py-12">
        <section aria-labelledby="pay-retainer" className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-1">
            <PayPageFirm token={token} name={view.firmName} letterhead={letterhead} />
            <h1 id="pay-retainer" className="text-sm text-ink-2">
              Retainer request
            </h1>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-4xl font-semibold text-ink tabular-nums" data-testid="pay-amount">
              {formatMoney(paid ? view.amountCents : view.leftCents + processingCents)}
            </p>
            <p className={`text-sm ${view.pastDue && view.leftCents > 0 ? "font-medium text-danger" : "text-ink-2"}`}>
              {paid ? "Paid" : view.pastDue && view.leftCents > 0 ? `Please pay now · asked for by ${formatDay(view.dueOn)}` : `Please pay by ${formatDay(view.dueOn)}`}
            </p>
          </div>
          {view.note ? <p className="whitespace-pre-line text-sm text-ink">{view.note}</p> : null}
          <p className="text-sm text-ink-2">
            {view.firmName} holds this money in trust for you. It stays yours until the firm earns it.
          </p>
        </section>
        <div className="flex min-w-0 flex-col gap-4 md:sticky md:top-6 md:col-start-2 md:row-span-2 md:row-start-1 md:self-start">
          {paid ? (
            <Card className="items-start gap-4 p-5" data-testid="pay-paid">
              <CircleCheck aria-hidden className="size-8 text-ok" />
              <div className="flex flex-col gap-1">
                <h2 className="text-base font-semibold text-ink">Paid in full</h2>
                <p className="text-sm text-ink-2">{view.paidAt ? `Paid ${formatInstant(view.paidAt, view.timeZone)}. ` : ""}Thank you.</p>
              </div>
              <ul className="flex w-full flex-col divide-y divide-line border-t border-line text-sm">
                {received.map((p, i) => (
                  <li key={i} className="flex justify-between gap-4 py-2">
                    <span className="text-ink-2">
                      {formatDay(p.receivedOn)} · {paymentLabel({ method: p.method, reference: null, cardLast4: p.cardLast4 }, paymentMethodLabel)}
                    </span>
                    <span className="text-ink tabular-nums">{formatMoney(p.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : view.leftCents <= 0 ? (
            <ProcessingPanel cents={processingCents} settlesOn={processing[0]?.settlesOn ?? null} />
          ) : online ? (
            <PayPanel token={token} on="retainer" firmName={view.firmName} payable={view.leftCents} />
          ) : (
            <OfflinePanel title={`${formatMoney(view.leftCents)} to pay`} firmName={view.firmName}>{view.paymentInstructions ? "Pay it into the firm's trust account, as below." : `Ask ${view.firmName} how to pay it into their trust account.`}</OfflinePanel>
          )}
          {view.paymentInstructions && view.leftCents > 0 ? <OtherWays online={online}>{view.paymentInstructions}</OtherWays> : null}
        </div>
        <section aria-label="The request" className="flex min-w-0 flex-col gap-6">
          <dl className="grid grid-cols-[6.5rem_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">To</dt>
            <dd className="min-w-0 text-ink">{view.clientName}</dd>
            <dt className="text-muted">From</dt>
            <PayPageFrom name={view.firmName} letterhead={letterhead} />
            <dt className="text-muted">Matter</dt>
            <dd className="min-w-0 text-ink">{view.matterNumber ? `${view.matterNumber} · ${view.matterName}` : view.matterName}</dd>
            <dt className="text-muted">Asked</dt>
            <dd className="text-ink">{formatDay(view.askedOn)}</dd>
          </dl>
          {view.receivedCents > 0 && !paid ? (
            <Card className="p-0">
              <dl className="flex flex-col gap-1.5 px-4 py-3 text-sm">
                <Sum label="Retainer" cents={view.amountCents} />
                <Sum label="Paid" cents={-view.receivedCents} />
                <Sum label="Left to pay" cents={view.leftCents + processingCents} strong />
              </dl>
            </Card>
          ) : null}
        </section>
      </main>
    </>
  );
}
