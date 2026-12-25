import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { NoPortal, PortalSkeleton } from "@/components/portal/portal-frame";
import { PortalJoin } from "@/components/portal/portal-join";
import { portalFirm, portalLink } from "@/server/portal/client";
import { readPortalSession } from "@/server/portal/cookie";

/*
 * A link the firm passed on: whoever it was made for types their email address and chooses a password. The page never
 * says whose link it is, or who the firm's clients are, except to them, signed in. Kept out of search engines, and the
 * link never leaves in a Referer header, which says only which site it's from (none at all would stop the form working
 * before the page's scripts load).
 */
export const metadata: Metadata = {
  title: { absolute: "Client portal" },
  robots: { index: false, follow: false },
  referrer: "strict-origin",
};

export default function JoinPage({ params }: PageProps<"/portal/[address]/join/[token]">) {
  return (
    <Suspense fallback={<PortalSkeleton />}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/portal/[address]/join/[token]">, "params">) {
  const { address, token } = await params;
  await connection();
  const firm = await portalFirm(address);
  if (!firm) return <NoPortal />;
  return <PortalJoin address={address} token={token} firm={firm} link={await portalLink(address, token, await readPortalSession())} />;
}
