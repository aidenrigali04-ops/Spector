import type { Metadata } from "next";
import { Suspense } from "react";
import { DraftsScreen } from "@/components/messages/drafts-screen";
import { draftsAndSent } from "@/server/messages/panels";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Drafts & sent" };

export default function DraftsPage() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <Drafts />
    </Suspense>
  );
}

async function Drafts() {
  const [viewer, lists] = await Promise.all([getViewer(), draftsAndSent()]);
  return <DraftsScreen {...lists} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />;
}
