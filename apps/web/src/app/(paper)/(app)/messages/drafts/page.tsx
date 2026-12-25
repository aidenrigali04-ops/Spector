import type { Metadata } from "next";
import { Suspense } from "react";
import { DraftsScreen } from "@/components/messages/drafts-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { draftsAndSent } from "@/server/messages/panels";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Drafts & sent" };

export default function DraftsPage() {
  return (
    <Suspense fallback={<ViewFrame title="Drafts & sent" back busy />}>
      <Drafts />
    </Suspense>
  );
}

async function Drafts() {
  const [viewer, lists] = await Promise.all([getViewer(), draftsAndSent()]);
  return (
    <ViewFrame title="Drafts & sent" back>
      <DraftsScreen {...lists} me={viewer.id} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />
    </ViewFrame>
  );
}
