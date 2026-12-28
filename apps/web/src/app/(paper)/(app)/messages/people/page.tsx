import type { Metadata } from "next";
import { Suspense } from "react";
import { PeopleScreen } from "@/components/messages/people-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { directory } from "@/server/messages/people";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "People" };

/** Everyone in the firm, to see who's here and write to them. */
export default function PeoplePage() {
  return (
    <Suspense fallback={<ViewFrame title="People" back busy />}>
      <People />
    </Suspense>
  );
}

async function People() {
  const [viewer, people] = await Promise.all([getViewer(), directory()]);
  return (
    <ViewFrame title="People" back>
      <PeopleScreen people={people} me={viewer.id} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />
    </ViewFrame>
  );
}
