import type { Metadata } from "next";
import { Suspense } from "react";
import { ClientsLoading, ClientsScreen } from "@/components/firm/client-screens";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { ModulePage } from "@/components/shell/module-page";
import { SignedIn } from "@/components/shell/signed-in";
import { foundationOn } from "@/lib/member";

export const metadata: Metadata = { title: "Clients" };

/** The firm's clients. With the firm database off, the "Not built yet." placement as before. */
export default function ClientsPage() {
  if (!foundationOn(process.env)) return <ModulePage href="/clients" />;
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={<ClientsLoading />}>
        <SignedIn area="Clients">
          <ClientsScreen />
        </SignedIn>
      </Suspense>
    </>
  );
}
