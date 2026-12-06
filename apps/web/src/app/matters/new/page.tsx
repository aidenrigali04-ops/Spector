import type { Metadata } from "next";
import { Suspense } from "react";
import { MattersLoading, NewMatterScreen } from "@/components/firm/matter-screens";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { SignedIn } from "@/components/shell/signed-in";

export const metadata: Metadata = { title: "New matter" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** "New matter" (`?client=<id>` preselects), for owners, admins and attorneys; not found for anyone else. */
export default function NewMatterPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={<MattersLoading />}>
        <SignedIn area="Matters">
          <NewMatter searchParams={searchParams} />
        </SignedIn>
      </Suspense>
    </>
  );
}

async function NewMatter({ searchParams }: { searchParams: SearchParams }) {
  const client = (await searchParams).client;
  return <NewMatterScreen clientId={typeof client === "string" ? client : undefined} />;
}
