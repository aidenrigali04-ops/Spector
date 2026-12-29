import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { NoPortal, PortalSkeleton } from "@/components/portal/portal-frame";
import { PortalHomeView } from "@/components/portal/portal-home";
import { PortalSignIn } from "@/components/portal/portal-sign-in";
import { portalFirm, portalHome, portalLawyers } from "@/server/portal/client";
import { readPortalSession } from "@/server/portal/cookie";
import { portalMeetingsIfRead } from "@/server/portal/meetings";

/*
 * A firm's client portal (Phase 3, Slice 3), at its published address: what a client signed in here is shown, or the
 * way to sign in. Read fresh each time, and kept out of search engines. A Referer header says only which site it's from:
 * with none at all, a browser sends a form with no origin, and Next refuses one sent before the page's scripts load.
 */
export async function generateMetadata({ params }: PageProps<"/portal/[address]">): Promise<Metadata> {
  const { address } = await params;
  await connection();
  const firm = await portalFirm(address).catch(() => null);
  return {
    title: { absolute: firm ? `${firm.firm} · Client portal` : "Client portal" },
    robots: { index: false, follow: false },
    referrer: "strict-origin",
  };
}

export default function PortalPage({ params, searchParams }: PageProps<"/portal/[address]">) {
  return (
    <Suspense fallback={<PortalSkeleton />}>
      <Loader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ params, searchParams }: Pick<PageProps<"/portal/[address]">, "params" | "searchParams">) {
  const [{ address }, { link, agreement, meeting }] = await Promise.all([params, searchParams]);
  await connection();
  const session = await readPortalSession();
  const [firm, home, lawyers, meetings] = await Promise.all([portalFirm(address), portalHome(address, session), portalLawyers(address, session), portalMeetingsIfRead(address, session)]);
  if (!firm) return <NoPortal />;
  if (!home) return <PortalSignIn address={address} firm={firm} />;
  return (
    <PortalHomeView
      address={address}
      firm={firm}
      home={home}
      lawyers={lawyers}
      meetings={meetings}
      now={new Date().toISOString()}
      notice={link === "other" ? "link" : agreement === "gone" ? "agreement" : meeting === "gone" ? "meeting" : null}
    />
  );
}
