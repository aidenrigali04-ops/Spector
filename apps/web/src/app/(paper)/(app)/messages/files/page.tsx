import type { Metadata } from "next";
import { Suspense } from "react";
import { FilesScreen } from "@/components/messages/files-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { filesForYou } from "@/server/messages/panels";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Files in Messages" };

/** The files sent in the viewer's conversations. */
export default function FilesPage() {
  return (
    <Suspense fallback={<ViewFrame title="Files" back busy />}>
      <Files />
    </Suspense>
  );
}

async function Files() {
  const [viewer, initial] = await Promise.all([getViewer(), filesForYou(null)]);
  return (
    <ViewFrame title="Files" back>
      <FilesScreen initial={initial} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />
    </ViewFrame>
  );
}
