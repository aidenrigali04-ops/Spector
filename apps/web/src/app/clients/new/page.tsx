import type { Metadata } from "next";
import { Suspense } from "react";
import { ClientsLoading, NewClientScreen } from "@/components/firm/client-screens";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { SignedIn } from "@/components/shell/signed-in";

export const metadata: Metadata = { title: "New client" };

/** "New client", for owners, admins and attorneys; not found for anyone else and with the firm database off. */
export default function NewClientPage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={<ClientsLoading />}>
        <SignedIn area="Clients">
          <NewClientScreen />
        </SignedIn>
      </Suspense>
    </>
  );
}
