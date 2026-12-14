import type { Metadata } from "next";
import { DuplicatesPage } from "@/components/crm/duplicates-page";

export const metadata: Metadata = { title: "Manage duplicates" };

/** Manage duplicates for clients, from the Clients index's Actions. */
export default function ClientDuplicatesPage() {
  return <DuplicatesPage object="client" />;
}
