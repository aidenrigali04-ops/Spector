import type { Metadata } from "next";
import { Suspense } from "react";
import { MattersLoading, MattersScreen } from "@/components/firm/matter-screens";
import { ModulePage } from "@/components/shell/module-page";
import { SignedIn } from "@/components/shell/signed-in";
import { foundationOn } from "@/lib/member";

export const metadata: Metadata = { title: "Matters" };

/** The firm's matters. With the firm database off, the "Not built yet." placement as before. */
export default function MattersPage() {
  if (!foundationOn(process.env)) return <ModulePage href="/matters" />;
  return (
    <>
      <Suspense fallback={<MattersLoading />}>
        <SignedIn area="Matters">
          <MattersScreen />
        </SignedIn>
      </Suspense>
    </>
  );
}
