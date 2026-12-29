import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { PayPage, PayPageFooter, PayPageNotice, PayPageSkeleton } from "@/components/billing/pay/pay-page";
import { RetainerPayPage } from "@/components/billing/pay/retainer-pay-page";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { clientIp } from "@/lib/auth-limits";
import { letterheadTheme, type Letterhead } from "@/lib/billing-letterhead";
import { BRAND_FONT_VARIABLES } from "@/lib/brand-fonts";
import { countPayView, onlinePaymentsOn, readPayPage, readPayPageLetterhead } from "@/server/billing/payments";
import { readRetainerPage } from "@/server/billing/retainers";

/*
 * Where a client pays an invoice or a retainer request, from the link the firm sent: no account, the link is the page. Test mode
 * until a real processor is connected. Kept out of search engines; the link never leaves in a Referer header.
 */
export const metadata: Metadata = {
  title: "Payment",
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
    const request = await readRetainerPage(token, false);
    if (request?.status === "canceled") {
      return (
        <PayPageNotice title="This request was canceled">
          There is nothing to pay from this link. If you have a question, contact {request.firmName}.
        </PayPageNotice>
      );
    }
    if (request) {
      const letterhead = await readPayPageLetterhead(token);
      return (
        <PayPageTheme letterhead={letterhead}>
          <RetainerPayPage token={token} view={request} letterhead={letterhead} online={onlinePaymentsOn(process.env)} />
        </PayPageTheme>
      );
    }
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
  const letterhead = await readPayPageLetterhead(token);
  return (
    <PayPageTheme letterhead={letterhead}>
      <PayPage token={token} view={view} letterhead={letterhead} online={onlinePaymentsOn(process.env)} />
    </PayPageTheme>
  );
}

/** The page in the firm's font, its buttons and links in the firm's color, over Spector's line. */
function PayPageTheme({ letterhead, children }: { letterhead: Letterhead | null; children: ReactNode }) {
  return (
    <>
      <div className={`contents ${letterhead ? BRAND_FONT_VARIABLES : ""}`} style={letterheadTheme(letterhead)}>
        {children}
      </div>
      <PayPageFooter />
    </>
  );
}
