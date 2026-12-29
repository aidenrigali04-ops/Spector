import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InvoicesClosed, InvoicesError } from "@/components/billing/invoices-index";
import { PaymentsIndex } from "@/components/billing/payments-index";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn } from "@/lib/member";
import { hasBillingExports } from "@/server/billing/exports";
import { seesBillingOn } from "@/server/billing/invoices";
import { readClientCreditsOn } from "@/server/billing/client-credit";
import { readPaymentsOn, settleDueTransfers, simulatedClockOn } from "@/server/billing/payments";
import { emailOn, readReminderSettingsOn } from "@/server/billing/email";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Payments" };

/** Payments: every payment and attempt on the invoices the reader can see, newest first, with the month's figures. */
export default function PaymentsPage() {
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
  const clock = simulatedClockOn(process.env);
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      if (!(await seesBillingOn(q, v.firm.id))) return null;
      const admin = v.role === "owner" || v.role === "admin";
      return { firmId: v.firm.id, canMoveClock: clock && admin, reminders: admin ? await readReminderSettingsOn(q, v.firm.id) : null };
    });
    if (loaded) {
      // With no scheduler on this computer, transfers whose day has come settle when someone looks.
      if (clock) await settleDueTransfers(loaded.firmId);
      const firmId = loaded.firmId;
      loaded = { ...loaded, ...(await asViewer(async (q) => ({ ...(await readPaymentsOn(q, firmId)), clientCredit: await readClientCreditsOn(q, firmId), exportsOn: await hasBillingExports(q) }))) };
    }
  } catch (err) {
    unstable_rethrow(err);
    console.error("Couldn't load payments:", err);
    return (
      <WithMember>
        <PageFrame title="Payments" nav={nav}>
          <InvoicesError />
        </PageFrame>
      </WithMember>
    );
  }
  return (
    <WithMember>
      <PageFrame title="Payments" nav={nav}>
        {loaded && "rows" in loaded ? <PaymentsIndex rows={loaded.rows} summary={loaded.summary} today={loaded.today} canMoveClock={loaded.canMoveClock} clientCredit={loaded.clientCredit} exportsOn={loaded.exportsOn} reminders={loaded.reminders} emailOn={emailOn(process.env)} /> : <InvoicesClosed />}
      </PageFrame>
    </WithMember>
  );
}
