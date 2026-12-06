import type { Metadata } from "next";
import { Suspense } from "react";
import { ClientLoading, ClientScreen } from "@/components/firm/client-screens";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { SignedIn } from "@/components/shell/signed-in";

// Never the client's name: a title is sent before the read decides whether the member may see it.
export const metadata: Metadata = { title: "Client" };

/** One client and its matters. Unknown, unreadable or walled: the same not-found. */
export default function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={<ClientLoading />}>
        <SignedIn area="Clients">
          <Client params={params} />
        </SignedIn>
      </Suspense>
    </>
  );
}

async function Client({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClientScreen id={id} />;
}
