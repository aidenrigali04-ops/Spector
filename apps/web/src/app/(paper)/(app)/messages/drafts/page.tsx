import type { Metadata } from "next";
import { Suspense } from "react";
import { DraftsScreen } from "@/components/messages/drafts-screen";
import { draftsAndSent } from "@/server/messages/panels";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Drafts & sent" };

export default function DraftsPage() {
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-[53px] shrink-0 items-center border-b border-line px-4">
        <h1 className="text-[17px] font-semibold text-ink">Drafts & sent</h1>
      </header>
      <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
        <Drafts />
      </Suspense>
    </section>
  );
}

async function Drafts() {
  const [viewer, lists] = await Promise.all([getViewer(), draftsAndSent()]);
  return <DraftsScreen {...lists} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />;
}
