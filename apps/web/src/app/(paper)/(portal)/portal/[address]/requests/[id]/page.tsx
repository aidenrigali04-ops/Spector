import type { Metadata } from "next";
import { after, connection } from "next/server";
import { Suspense } from "react";
import { NoPortal, PortalSkeleton } from "@/components/portal/portal-frame";
import { NothingHere, PortalRequestView } from "@/components/portal/portal-request";
import { PortalSignIn } from "@/components/portal/portal-sign-in";
import { portalFirm, portalHome } from "@/server/portal/client";
import { readPortalSession } from "@/server/portal/cookie";
import { portalRequest, requestOpened } from "@/server/portal/requests";

/*
 * One thing the firm asked a client for (Phase 3, Slice 4). Its address can be passed on: signed out, it asks who they
 * are, and to anyone but the person asked it says nothing about it.
 */
export const metadata: Metadata = {
  title: { absolute: "Client portal" },
  robots: { index: false, follow: false },
  referrer: "strict-origin",
};

type Props = PageProps<"/portal/[address]/requests/[id]">;

export default function RequestPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PortalSkeleton />}>
      <Loader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ params, searchParams }: Props) {
  const [{ address, id }, { link, say }] = await Promise.all([params, searchParams]);
  await connection();
  const session = await readPortalSession();
  const [firm, request] = await Promise.all([portalFirm(address), portalRequest(address, session, id)]);
  if (!firm) return <NoPortal />;
  if (request) {
    after(() => requestOpened(address, session, id));
    return <PortalRequestView address={address} firm={firm} request={request} say={say === "none" ? say : null} now={new Date().toISOString()} />;
  }
  return (await portalHome(address, session)) ? <NothingHere address={address} firm={firm} /> : <PortalSignIn address={address} firm={firm} to={id} used={link === "used"} />;
}
