import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicePage } from "@/components/billing/invoice-page";
import { InvoicesError } from "@/components/billing/invoices-index";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import type { InvoiceDetail } from "@/lib/billing";
import type { InvoicePayment } from "@/lib/billing-pay";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { readInvoiceOn } from "@/server/billing/invoice";
import { payLinkToken } from "@/server/billing/pay-link";
import { readInvoicePaymentsOn } from "@/server/billing/payments";
import { asViewer, row } from "@/server/sql";

export const metadata: Metadata = { title: "Invoice" };

/** One invoice: its amount and status, who it bills, its lines, its payments and what has happened to it. */
export default function InvoiceRoute({ params }: PageProps<"/invoices/[id]">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/invoices/[id]">, "params">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const { id } = await params;
  const nav = navFeatures(process.env);
  let invoice: InvoiceDetail | null;
  let payments: InvoicePayment[] = [];
  let today = "";
  try {
    invoice = await asViewer(async (q, v) => {
      const found = await readInvoiceOn(q, v.firm.id, id);
      if (!found) return null;
      [payments, today] = await Promise.all([
        found.status === "draft" ? [] : readInvoicePaymentsOn(q, found.id),
        row<{ d: string }>(q, "select private.billing_today($1)::text as d", [v.firm.id]).then((r) => r!.d),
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
  return (
    <WithMember>
      <PageFrame title={invoice.number ? `Invoice ${invoice.number}` : "Draft invoice"} nav={nav}>
        <InvoicePage
          key={`${invoice.id}:${invoice.status}`}
          invoice={invoice}
          payments={payments}
          today={today}
          payPath={invoice.status === "draft" ? null : `/pay/${payLinkToken(invoice.id)}`}
        />
      </PageFrame>
    </WithMember>
  );
}
