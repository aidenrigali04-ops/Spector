import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicesError } from "@/components/billing/invoices-index";
import { RetainerPage } from "@/components/billing/retainer-page";
import { ViewOnlyBanner } from "@/components/crm/view-only-banner";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { emailOn } from "@/server/billing/email";
import { hasRetainers } from "@/server/billing/payments";
import { readRetainerOn, retainerPayPath } from "@/server/billing/retainers";
import { billingTodayOn } from "@/server/billing/time";
import { viewOnly } from "@/server/crm/view-only";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Retainer request" };

/** One retainer request: what was asked and what came in, its payments, and what has happened to it. */
export default function RetainerRoute({ params }: PageProps<"/invoices/retainers/[id]">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/invoices/retainers/[id]">, "params">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const { id } = await params;
  const nav = navFeatures(process.env);
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      const retainer = (await hasRetainers(q)) ? await readRetainerOn(q, v.firm.id, id) : null;
      return retainer ? { retainer, today: await billingTodayOn(q, v.firm.id) } : null;
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load a retainer request:", err);
    return (
      <WithMember>
        <PageFrame title="Retainer request" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  // One the reader can't see reads exactly as one that doesn't exist.
  if (!loaded) notFound();
  const { retainer, today } = loaded;
  const looks = await viewOnly("matter", retainer.matterId);
  return (
    <WithMember>
      <PageFrame title="Retainer request" nav={nav}>
        {looks ? <ViewOnlyBanner object="matter" ask={looks.ask} /> : null}
        <RetainerPage key={retainer.id} retainer={retainer} readOnly={looks !== null} today={today} payPath={retainerPayPath(retainer.id)} emailOn={emailOn(process.env)} />
      </PageFrame>
    </WithMember>
  );
}
