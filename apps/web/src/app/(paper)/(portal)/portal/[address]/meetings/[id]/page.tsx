import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NoPortal, PortalSkeleton } from "@/components/portal/portal-frame";
import { PortalMeetingView } from "@/components/portal/portal-meetings";
import { PortalSignIn } from "@/components/portal/portal-sign-in";
import { portalFirm, portalHome } from "@/server/portal/client";
import { readPortalSession } from "@/server/portal/cookie";
import { portalMeeting } from "@/server/portal/meetings";

/*
 * A meeting the firm shows its client (Meetings redesign R4), with its recap. Signed out, it asks who they are; to
 * anyone it isn't shown to, or not any more, it says nothing about it.
 */
export const metadata: Metadata = {
  title: { absolute: "Client portal" },
  robots: { index: false, follow: false },
  referrer: "strict-origin",
};

type Props = PageProps<"/portal/[address]/meetings/[id]">;

export default function PortalMeetingPage({ params }: Pick<Props, "params">) {
  return (
    <Suspense fallback={<PortalSkeleton />}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<Props, "params">) {
  const { address, id } = await params;
  await connection();
  const session = await readPortalSession();
  const [firm, home, meeting] = await Promise.all([portalFirm(address), portalHome(address, session), portalMeeting(address, session, id)]);
  if (!firm) return <NoPortal />;
  if (!home) return <PortalSignIn address={address} firm={firm} />;
  if (!meeting) redirect(`/portal/${address}?meeting=gone`);
  const theirs = new Set(meeting.requests);
  return (
    <PortalMeetingView
      address={address}
      firm={firm}
      meeting={meeting}
      asked={(home.requests ?? []).filter((r) => theirs.has(r.id))}
      now={new Date().toISOString()}
    />
  );
}
