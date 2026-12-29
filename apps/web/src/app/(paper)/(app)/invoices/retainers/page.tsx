import type { Metadata } from "next";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicesClosed, InvoicesError } from "@/components/billing/invoices-index";
import { RetainersIndex } from "@/components/billing/retainers-index";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import type { RetainerRow } from "@/lib/billing-retainers";
import { billableMattersOn, seesBillingOn, type Choice } from "@/server/billing/invoices";
import { hasRetainers, settleDueTransfers, simulatedClockOn } from "@/server/billing/payments";
import { readRetainersOn, RETAINERS_SHOWN } from "@/server/billing/retainers";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Retainers" };

/** Retainers (M5, Slice 5c): what the firm has asked clients to pay in advance, and what came in. */
export default function RetainersPage() {
  return (
    <Suspense fallback={null}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const nav = navFeatures(process.env);
  let loaded: { rows: RetainerRow[]; matters: Choice[] } | null = null;
  let soon = false;
  try {
    const { firmId, sees, on } = await asViewer(async (q, v) => ({ firmId: v.firm.id, sees: await seesBillingOn(q, v.firm.id), on: await hasRetainers(q) }));
    soon = sees && !on;
    if (sees && on) {
      // With no scheduler on this computer, transfers whose day has come settle when someone looks.
      if (simulatedClockOn(process.env)) await settleDueTransfers(firmId);
      loaded = await asViewer(async (q) => ({ rows: (await readRetainersOn(q, firmId)).rows, matters: await billableMattersOn(q, firmId) }));
    }
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load the retainer requests:", err);
    return (
      <WithMember>
        <PageFrame title="Retainers" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  if (soon) redirect("/invoices");
  return (
    <WithMember>
      <PageFrame title="Retainers" nav={nav}>
        {loaded ? <RetainersIndex rows={loaded.rows} matters={loaded.matters} shownAtMost={RETAINERS_SHOWN} /> : <InvoicesClosed />}
      </PageFrame>
    </WithMember>
  );
}
