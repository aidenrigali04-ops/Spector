import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { AgreementView, AgreementViewSkeleton } from "@/components/agreements/agreement-view";
import { aiFeatureOn } from "@/lib/ai-features";
import { chatOn } from "@/lib/chat-server";
import { agreementChat } from "@/server/agreements/chat";
import { filedEngagement } from "@/server/agreements/onboarding";
import { getAgreementOn } from "@/server/agreements/queries";
import { agreementRetainerOn } from "@/server/agreements/retainers";
import { sweepAgreements } from "@/server/agreements/run";
import { viewOnly } from "@/server/crm/view-only";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Agreement" };

/**
 * One agreement, as PandaDoc's document page: the agreement on its page with each field in its signer's colour,
 * and the panel beside it (recipients, variables, history). One the reader can't see is a 404, whichever reason.
 */
export default function AgreementPage({ params, searchParams }: PageProps<"/agreements/[id]">) {
  return (
    <Suspense fallback={<AgreementViewSkeleton />}>
      <Loader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ params, searchParams }: Pick<PageProps<"/agreements/[id]">, "params" | "searchParams">) {
  const [{ id }, { signed, ai }] = await Promise.all([params, searchParams]);
  await sweepAgreements();
  let loaded;
  try {
    loaded = await asViewer(async (q, viewer) => ({
      agreement: await getAgreementOn(q, viewer, id),
      retainer: await agreementRetainerOn(q, id),
      reader: { id: viewer.id },
      now: new Date().toISOString(),
      timeZone: viewer.firm.timezone,
    }));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load an agreement:", error);
    throw error;
  }
  if (!loaded.agreement || loaded.agreement.deleted_at) notFound();
  const { matter_id, client_id, status } = loaded.agreement;
  const looks = await (matter_id ? viewOnly("matter", matter_id) : viewOnly("client", client_id));
  const filed = status === "completed" && matter_id && !looks ? await filedEngagement(id) : null;
  // ?signed=1: back from signing it in Spector. ?ai=1: with Spector open beside it, where the chat on it goes on.
  return (
    <AgreementView
      {...loaded}
      agreement={loaded.agreement}
      viewOnly={looks}
      filed={filed}
      justSigned={signed === "1"}
      chatOn={chatOn(process.env)}
      canReword={aiFeatureOn(process.env, "agreements-reword")}
      canWrite={aiFeatureOn(process.env, "agreements-write")}
      canProofread={aiFeatureOn(process.env, "agreements-proofread")}
      canImprove={aiFeatureOn(process.env, "agreements-improve")}
      canFill={aiFeatureOn(process.env, "agreements-fill")}
      openAi={ai === "1"}
      keptChat={agreementChat(id)}
    />
  );
}
