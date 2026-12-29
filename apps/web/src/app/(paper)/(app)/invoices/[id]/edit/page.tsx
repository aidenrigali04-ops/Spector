import type { Metadata } from "next";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoiceEditor } from "@/components/billing/invoice-editor";
import { InvoicesError } from "@/components/billing/invoices-index";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import type { InvoiceDetail } from "@/lib/billing";
import type { FlatFee } from "@/lib/billing-lists";
import type { TaxRate } from "@/lib/billing-tax";
import type { WorkItem } from "@/lib/billing-time";
import { aiFeatureOn } from "@/lib/ai-features";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { draftBudgetOn, type MatterBudget } from "@/server/billing/budget";
import { clientCreditAvailableOn } from "@/server/billing/client-credit";
import { emailOn } from "@/server/billing/email";
import { readInvoiceOn, timekeepersOn, type Timekeeper } from "@/server/billing/invoice";
import { billableMattersOn } from "@/server/billing/invoices";
import { readFlatFeesOn } from "@/server/billing/lists";
import { readTaxRatesOn } from "@/server/billing/tax";
import { hasSignedTermsOn } from "@/server/billing/terms";
import { takesCodesOn, unbilledOn } from "@/server/billing/time";
import { viewOnly } from "@/server/crm/view-only";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Edit invoice" };

/** A draft's editor. A finalized invoice has no editor: its address opens the invoice. */
export default function EditInvoiceRoute({ params }: PageProps<"/invoices/[id]/edit">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/invoices/[id]/edit">, "params">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const { id } = await params;
  const nav = navFeatures(process.env);
  let loaded: { invoice: InvoiceDetail | null; timekeepers: Timekeeper[]; today: string; me: string; unbilled: WorkItem[]; matters: { id: string; label: string }[]; creditCents: number; budget: MatterBudget | null; flatFees: FlatFee[]; taxRates: TaxRate[]; takesCodes: boolean; termsOn: boolean };
  try {
    loaded = await asViewer(async (q, v) => {
      const invoice = await readInvoiceOn(q, v.firm.id, id);
      if (!invoice) return { invoice, timekeepers: [], today: "", me: v.id, unbilled: [], matters: [], creditCents: 0, budget: null, flatFees: [], taxRates: [], takesCodes: false, termsOn: false };
      const [timekeepers, today, unbilled, matters, creditCents, budget, flatFees, taxRates, coded, termsOn] = await Promise.all([
        timekeepersOn(q, v.firm.id),
        q.query<{ d: string }>("select private.billing_today($1)::text as d", [v.firm.id]),
        invoice.status === "draft" ? unbilledOn(q, v.firm.id, invoice.matterId) : Promise.resolve([]),
        invoice.status === "draft" ? billableMattersOn(q, v.firm.id) : Promise.resolve([]),
        invoice.status === "draft" ? clientCreditAvailableOn(q, invoice.id) : 0,
        invoice.status === "draft" ? draftBudgetOn(q, invoice.matterId) : null,
        invoice.status === "draft" ? readFlatFeesOn(q, v.firm.id) : [],
        invoice.status === "draft" ? readTaxRatesOn(q, v.firm.id) : [],
        invoice.status === "draft" ? takesCodesOn(q, [invoice.matterId]) : [],
        invoice.status === "draft" && aiFeatureOn(process.env, "invoices-prebill") ? hasSignedTermsOn(q, v.firm.id, invoice.matterId, invoice.clientId) : false,
      ]);
      return { invoice, timekeepers, today: today.rows[0]!.d, me: v.id, unbilled, matters, creditCents, budget, flatFees, taxRates, takesCodes: coded.length > 0, termsOn };
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load a draft invoice:", err);
    return (
      <WithMember>
        <PageFrame title="Edit invoice" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  const { invoice, timekeepers, today, me, unbilled, matters, creditCents, budget, flatFees, taxRates, takesCodes, termsOn } = loaded;
  if (!invoice) notFound();
  if (invoice.status !== "draft" || (await viewOnly("matter", invoice.matterId))) redirect(`/invoices/${invoice.id}`);
  return (
    <WithMember>
      <PageFrame title="Draft invoice" nav={nav}>
        <InvoiceEditor key={invoice.id} invoice={invoice} timekeepers={timekeepers} today={today} me={me} unbilled={unbilled} matters={matters} creditCents={creditCents} budget={budget} flatFees={flatFees} taxRates={taxRates} takesCodes={takesCodes} termsOn={termsOn} wordsOn={aiFeatureOn(process.env, "invoices-narratives")} emailOn={emailOn(process.env)} />
      </PageFrame>
    </WithMember>
  );
}
