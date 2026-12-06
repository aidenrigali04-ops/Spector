import type { Metadata } from "next";
import { Suspense } from "react";
import { MatterLoading, MatterScreen } from "@/components/firm/matter-screens";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { SignedIn } from "@/components/shell/signed-in";

// Never the matter's name: a title is sent before the read decides whether the member may see it.
export const metadata: Metadata = { title: "Matter" };

/** One matter: checks, team, access and activity. Unknown, unreadable or walled: the same not-found. */
export default function MatterPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={<MatterLoading />}>
        <SignedIn area="Matters">
          <Matter params={params} />
        </SignedIn>
      </Suspense>
    </>
  );
}

async function Matter({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MatterScreen id={id} />;
}
