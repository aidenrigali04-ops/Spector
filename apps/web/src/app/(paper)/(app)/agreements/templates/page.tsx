import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { TemplatesPage, TemplatesPageSkeleton } from "@/components/agreements/templates-page";
import { aiFeatureOn } from "@/lib/ai-features";
import { canSend, listAgreementTemplatesOn } from "@/server/agreements/queries";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Templates · Agreements" };

/** The firm's templates and Spector's starters, as PandaDoc's template library. */
export default function AgreementTemplatesPage() {
  return (
    <Suspense fallback={<TemplatesPageSkeleton />}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => ({ templates: await listAgreementTemplatesOn(q, v), canSend: canSend(v.role) }));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load agreement templates:", error);
    throw error;
  }
  return <TemplatesPage templates={loaded.templates} canSend={loaded.canSend} describes={aiFeatureOn(process.env, "agreements-draft")} />;
}
