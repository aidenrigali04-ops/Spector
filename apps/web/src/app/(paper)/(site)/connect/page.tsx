import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ConnectPage } from "@/components/site/connect/connect-page";
import { retentionDays } from "@/lib/check-retention";
import { connectorOn } from "@/lib/connector/settings";

export const metadata: Metadata = {
  title: { absolute: "Add Spector to ChatGPT, Claude or Cursor | Spector" },
  description: "Spector checks every citation your AI assistant writes before you rely on it. Free for 7 days, with no account and nothing to install.",
  alternates: { canonical: "/connect" },
};

/** Waits for the request: whether the connector is on decides between this page and a 404, before anything is sent. */
export const instant = false;

/** The connector's setup page: pick an assistant, copy a link, paste it. Not there while the connector is off. */
export default async function Page() {
  await connection();
  if (!connectorOn(process.env)) notFound();
  return <ConnectPage keptDays={retentionDays(process.env)} />;
}
