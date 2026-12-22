import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicePage } from "@/components/billing/invoice-page";
import { InvoicesError } from "@/components/billing/invoices-index";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import type { InvoiceDetail } from "@/lib/billing";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { readInvoiceOn } from "@/server/billing/invoice";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Invoice" };

/** One invoice: its amount and status, who it bills, its lines and what has happened to it. */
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
  try {
    invoice = await asViewer((q, v) => readInvoiceOn(q, v.firm.id, id));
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
        <InvoicePage key={`${invoice.id}:${invoice.status}`} invoice={invoice} />
      </PageFrame>
    </WithMember>
  );
}
