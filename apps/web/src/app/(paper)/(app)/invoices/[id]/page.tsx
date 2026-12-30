import type { PrebillFinding } from "@spector/core";
import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicePage } from "@/components/billing/invoice-page";
import { InvoicesError } from "@/components/billing/invoices-index";
import { ViewOnlyBanner } from "@/components/crm/view-only-banner";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import type { CreditNote, InvoiceDetail } from "@/lib/billing";
import type { InvoiceDispute, InvoicePayment, InvoiceRefund } from "@/lib/billing-pay";
import { aiFeatureOn } from "@/lib/ai-features";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { draftBudgetOn, type MatterBudget } from "@/server/billing/budget";
import { readCreditNotesOn } from "@/server/billing/credit-notes";
import { readInvoiceDisputesOn } from "@/server/billing/disputes";
import { emailOn, readInvoiceEmailsOn, readReminderSettingsOn } from "@/server/billing/email";
import { ledesSetupOn, type LedesSetup } from "@/server/billing/exports";
import { readInvoiceOn } from "@/server/billing/invoice";
import { payLinkToken } from "@/server/billing/pay-link";
import { readInvoicePaymentsOn, readInvoiceRefundsOn } from "@/server/billing/payments";
import { prebillCheckOn } from "@/server/billing/prebill";
import { viewOnly } from "@/server/crm/view-only";
import { asViewer, row } from "@/server/sql";
import { administers } from "@/server/viewer";

export const metadata: Metadata = { title: "Invoice" };

/** One invoice: its amount and status, who it bills, its lines, its payments and credit notes, and what has happened to it. */
export default function InvoiceRoute({ params, searchParams }: PageProps<"/invoices/[id]">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ params, searchParams }: Pick<PageProps<"/invoices/[id]">, "params" | "searchParams">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const { id } = await params;
  // "Finalize and send" in the editor lands here with the email open.
  const sendNow = (await searchParams).send === "1";
  const nav = navFeatures(process.env);
  let invoice: InvoiceDetail | null;
  let payments: InvoicePayment[] = [];
  let refunds: InvoiceRefund[] | null = null;
  let disputes: InvoiceDispute[] = [];
  let creditNotes: CreditNote[] = [];
  let today = "";
  let emailWaiting = false;
  let remindersOn = false;
  let ledes: LedesSetup | null = null;
  let budget: MatterBudget | null = null;
  let isAdmin = false;
  let me = "";
  try {
    invoice = await asViewer(async (q, v) => {
      const found = await readInvoiceOn(q, v.firm.id, id);
      if (!found) return null;
      isAdmin = administers(v.role);
      me = v.id;
      [payments, refunds, disputes, creditNotes, today, emailWaiting, remindersOn, ledes, budget] = await Promise.all([
        found.status === "draft" ? [] : readInvoicePaymentsOn(q, found.id),
        found.status === "draft" ? null : readInvoiceRefundsOn(q, found.id),
        found.status === "draft" ? [] : readInvoiceDisputesOn(q, found.id),
        found.status === "draft" ? [] : readCreditNotesOn(q, found.id),
        row<{ d: string }>(q, "select private.billing_today($1)::text as d", [v.firm.id]).then((r) => r!.d),
        found.status === "draft" || !emailOn(process.env) ? false : readInvoiceEmailsOn(q, found.id).then((emails) => emails.some((e) => e.status === "queued" || e.status === "sending")),
        found.status === "open" ? readReminderSettingsOn(q, v.firm.id).then((s) => s.on) : false,
        ledesSetupOn(q, found.id),
        found.status === "draft" ? draftBudgetOn(q, found.matterId) : null,
      ]);
      return found;
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load an invoice:", err);
    return (
      <WithMember>
        <PageFrame title="Invoice" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  // An invoice the reader can't see reads exactly as one that doesn't exist.
  if (!invoice) notFound();
  // On its own, so a check that fails says so and the draft still opens.
  let findings: PrebillFinding[] | null = [];
  if (invoice.status === "draft") {
    try {
      findings = (await asViewer((q) => prebillCheckOn(q, id))) ?? [];
    } catch (err) {
      unstable_rethrow(err);
      console.error("Couldn't check a draft:", err);
      findings = null;
    }
  }
  const looks = await viewOnly("matter", invoice.matterId);
  return (
    <WithMember>
      <PageFrame title={invoice.number ? `Invoice ${invoice.number}` : "Draft invoice"} nav={nav}>
        {looks ? <ViewOnlyBanner object="matter" {...looks} /> : null}
        <InvoicePage
          key={`${invoice.id}:${invoice.status}`}
          invoice={invoice}
          readOnly={looks !== null}
          payments={payments}
          refunds={refunds}
          disputes={disputes}
          creditNotes={creditNotes}
          today={today}
          payPath={invoice.status === "draft" ? null : `/pay/${payLinkToken(invoice.id)}`}
          emailOn={emailOn(process.env)}
          emailWaiting={emailWaiting}
          sendNow={sendNow}
          remindersOn={remindersOn}
          ledes={ledes}
          budget={budget}
          findings={findings}
          administers={isAdmin}
          draftsFor={aiFeatureOn(process.env, "invoices-collections") ? me : null}
        />
      </PageFrame>
    </WithMember>
  );
}
