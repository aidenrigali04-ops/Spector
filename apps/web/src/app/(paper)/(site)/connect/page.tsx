import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ConnectPage } from "@/components/site/connect/connect-page";
import { retentionDays } from "@/lib/check-retention";
import { sitePageMetadata } from "@/components/site/site-pages";
import { connectorOn, connectorSettings } from "@/lib/connector/settings";

export const metadata: Metadata = sitePageMetadata("connect");

/** Waits for the request: whether the connector is on decides between this page and a 404, before anything is sent. */
export const instant = false;

/** The connector's page: what it does, and the setup (pick an assistant, copy a link, paste it). Not there while the connector is off. */
export default async function Page() {
  await connection();
  if (!connectorOn(process.env)) notFound();
  return <ConnectPage keptDays={retentionDays(process.env)} dailyChecks={connectorSettings(process.env).demoDailyRuns} />;
}
