import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { NoPortal, PortalSkeleton } from "@/components/portal/portal-frame";
import { PortalJoin } from "@/components/portal/portal-join";
import { portalFirm, portalLink, UUID } from "@/server/portal/client";
import { readPortalSession } from "@/server/portal/cookie";
import { placeIn } from "@/server/portal/requests";

/*
 * A link the firm passed on: whoever it was made for types their email address and chooses a password. The page never
 * says whose link it is, or who the firm's clients are, except to them, signed in. Kept out of search engines, and the
 * link never leaves in a Referer header, which says only which site it's from (none at all would stop the form working
 * before the page's scripts load).
 *
 * With `?to=`, it goes on to something the firm asked them for. Opened again once it's used, as a link in a message is,
 * it goes straight there: that page asks who they are.
 */
export const metadata: Metadata = {
  title: { absolute: "Client portal" },
  robots: { index: false, follow: false },
  referrer: "strict-origin",
};

export default function JoinPage({ params, searchParams }: PageProps<"/portal/[address]/join/[token]">) {
  return (
    <Suspense fallback={<PortalSkeleton />}>
      <Loader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ params, searchParams }: PageProps<"/portal/[address]/join/[token]">) {
  const [{ address, token }, asked] = await Promise.all([params, searchParams]);
  await connection();
  const firm = await portalFirm(address);
  if (!firm) return <NoPortal />;
  const to = typeof asked.to === "string" && UUID.test(asked.to) ? asked.to : null;
  const link = await portalLink(address, token, await readPortalSession());
  if (!link && to) redirect(`${placeIn(address, to)}?link=used`);
  return <PortalJoin address={address} token={token} to={to} firm={firm} link={link} />;
}
