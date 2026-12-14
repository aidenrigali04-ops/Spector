import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { AgreementView, AgreementViewSkeleton } from "@/components/agreements/agreement-view";
import { getAgreementOn } from "@/server/agreements/queries";
import { sweepAgreements } from "@/server/agreements/run";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Agreement" };

/**
 * One agreement, as PandaDoc's document page: the agreement on its page with each field in its signer's colour,
 * and the panel beside it (recipients, variables, history). One the reader can't see is a 404, whichever reason.
 */
export default function AgreementPage({ params }: PageProps<"/agreements/[id]">) {
  return (
    <Suspense fallback={<AgreementViewSkeleton />}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/agreements/[id]">, "params">) {
  const { id } = await params;
  await sweepAgreements();
  let loaded;
  try {
    loaded = await asViewer(async (q, viewer) => ({ agreement: await getAgreementOn(q, viewer, id), timeZone: viewer.firm.timezone }));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load an agreement:", error);
    throw error;
  }
  if (!loaded.agreement || loaded.agreement.deleted_at) notFound();
  return <AgreementView agreement={loaded.agreement} timeZone={loaded.timeZone} />;
}
