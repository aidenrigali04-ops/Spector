import type { Metadata } from "next";
import { Suspense } from "react";
import { ClientsLoading, NewClientScreen } from "@/components/firm/client-screens";
import { SignedIn } from "@/components/shell/signed-in";

export const metadata: Metadata = { title: "New client" };

/** "New client", for owners, admins and attorneys; not found for anyone else and with the firm database off. */
export default function NewClientPage() {
  return (
    <>
      <Suspense fallback={<ClientsLoading />}>
        <SignedIn area="Clients">
          <NewClientScreen />
        </SignedIn>
      </Suspense>
    </>
  );
}
