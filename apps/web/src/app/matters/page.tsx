import type { Metadata } from "next";
import { Suspense } from "react";
import { MattersLoading, MattersScreen } from "@/components/firm/matter-screens";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { ModulePage } from "@/components/shell/module-page";
import { SignedIn } from "@/components/shell/signed-in";
import { foundationOn } from "@/lib/member";

export const metadata: Metadata = { title: "Matters" };

/** The firm's matters. With the firm database off, the "Not built yet." placement as before. */
export default function MattersPage() {
  if (!foundationOn(process.env)) return <ModulePage href="/matters" />;
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={<MattersLoading />}>
        <SignedIn area="Matters">
          <MattersScreen />
        </SignedIn>
      </Suspense>
    </>
  );
}
