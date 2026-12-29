import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BillingRunPage } from "@/components/billing/billing-run";
import { BillingScroll } from "@/components/billing/billing-scroll";
import { InvoicesError } from "@/components/billing/invoices-index";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { emailOn } from "@/server/billing/email";
import { readBillingRunOn } from "@/server/billing/runs";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Billing run" };

/** One billing run (M5, Slice 5a): the invoices made together, by what each waits for. */
export default function BillingRunRoute({ params }: PageProps<"/invoices/runs/[id]">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/invoices/runs/[id]">, "params">) {
  await connection();
  if (!foundationOn(process.env)) notFound();
  const { id } = await params;
  const nav = navFeatures(process.env);
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => ({ run: await readBillingRunOn(q, v.firm.id, id), timeZone: v.firm.timezone }));
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load a billing run:", err);
    return (
      <WithMember>
        <PageFrame title="Billing run" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  // A run of nothing but invoices the reader can't open reads as one that doesn't exist.
  if (!loaded.run) notFound();
  return (
    <WithMember>
      <PageFrame title="Billing run" nav={nav}>
        <BillingScroll>
          <BillingRunPage key={loaded.run.id} run={loaded.run} timeZone={loaded.timeZone} emailOn={emailOn(process.env)} />
        </BillingScroll>
      </PageFrame>
    </WithMember>
  );
}
