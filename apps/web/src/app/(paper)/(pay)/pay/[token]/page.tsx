import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { PayPage, PayPageNotice, PayPageSkeleton } from "@/components/billing/pay/pay-page";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { clientIp } from "@/lib/auth-limits";
import { countPayView, onlinePaymentsOn, readPayPage } from "@/server/billing/payments";

/*
 * Where a client pays an invoice, from the link the firm sent: no account, the link is the invoice. Test mode
 * until a real processor is connected. Kept out of search engines; the link never leaves in a Referer header.
 */
export const metadata: Metadata = {
  title: "Pay invoice",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function PayRoute({ params }: PageProps<"/pay/[token]">) {
  return (
    <Suspense fallback={<PayPageSkeleton />}>
      <KeepsEarly>
        <Loader params={params} />
      </KeepsEarly>
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/pay/[token]">, "params">) {
  const { token } = await params;
  // Every opening is read fresh (it may have been paid since): never prerendered.
  await connection();
  const counted = await countPayView(clientIp(await headers(), process.env));
  if (counted !== "ok") {
    return (
      <PayPageNotice title={counted === "limited" ? "Too many requests" : "This page didn't load"}>
        {counted === "limited" ? "Wait a few minutes, then open the link again." : "Try again in a moment."}
      </PayPageNotice>
    );
  }
  const view = await readPayPage(token, false);
  if (!view) {
    return (
      <PayPageNotice title="This payment link isn't valid">
        Check you opened the whole link from the message you were sent. If it still doesn&apos;t open, ask whoever sent it for a new one.
      </PayPageNotice>
    );
  }
  if (view.status === "void") {
    return (
      <PayPageNotice title={`Invoice ${view.number} was voided`}>
        Nothing is owed on it.{view.replaced ? ` ${view.firmName} has issued a corrected invoice in its place.` : ""} If you have a question, contact {view.firmName}.
      </PayPageNotice>
    );
  }
  return <PayPage token={token} view={view} online={onlinePaymentsOn(process.env)} />;
}
