import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { TemplatesPage, TemplatesPageSkeleton } from "@/components/agreements/templates-page";
import { listAgreementTemplatesOn } from "@/server/agreements/queries";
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
  let templates;
  try {
    templates = await asViewer((q, v) => listAgreementTemplatesOn(q, v));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load agreement templates:", error);
    throw error;
  }
  return <TemplatesPage templates={templates} />;
}
