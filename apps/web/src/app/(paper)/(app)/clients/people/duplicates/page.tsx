import type { Metadata } from "next";
import { DuplicatesPage } from "@/components/crm/duplicates-page";

export const metadata: Metadata = { title: "Manage duplicates" };

/** Manage duplicates for people, from the People index's Actions. */
export default function PeopleDuplicatesPage() {
  return <DuplicatesPage object="person" />;
}
