import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicesError } from "@/components/billing/invoices-index";
import { NewInvoice } from "@/components/billing/new-invoice";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { aiFeatureOn } from "@/lib/ai-features";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { billableMattersOn, seesBillingOn } from "@/server/billing/invoices";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "New invoice" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Start an invoice: choose the matter (already chosen when the link came from a matter), then the draft opens. */
export default function NewInvoicePage({ searchParams }: PageProps<"/invoices/new">) {
  return (
    <Suspense fallback={null}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: Pick<PageProps<"/invoices/new">, "searchParams">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  const asked = (await searchParams).matter;
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => ((await seesBillingOn(q, v.firm.id)) ? { matters: await billableMattersOn(q, v.firm.id), me: v.id } : null));
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load the matters to bill:", err);
    return (
      <WithMember>
        <PageFrame title="New invoice" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  // Someone who doesn't see billing finds nothing at any invoice address.
  if (!loaded) notFound();
  const { matters, me } = loaded;
  const matterId = typeof asked === "string" && UUID.test(asked) && matters.some((m) => m.id === asked.toLowerCase()) ? asked.toLowerCase() : null;
  return (
    <WithMember>
      <PageFrame title="New invoice" nav={nav}>
        <NewInvoice matters={matters} matterId={matterId} wordsFor={aiFeatureOn(process.env, "invoices-draft") ? me : null} />
      </PageFrame>
    </WithMember>
  );
}
