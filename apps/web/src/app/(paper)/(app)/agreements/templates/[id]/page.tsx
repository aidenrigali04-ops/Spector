import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { TemplateView, TemplateViewSkeleton } from "@/components/agreements/template-view";
import { getTemplateOn } from "@/server/agreements/library";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Template · Agreements" };

/** One template: the firm's to edit (its text, parties and details), or one of Spector's starters to read and duplicate. */
export default function AgreementTemplatePage({ params }: PageProps<"/agreements/templates/[id]">) {
  return (
    <Suspense fallback={<TemplateViewSkeleton />}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/agreements/templates/[id]">, "params">) {
  const { id } = await params;
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => ({ template: await getTemplateOn(q, v, id), timeZone: v.firm.timezone }));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load an agreement template:", error);
    throw error;
  }
  if (!loaded.template) notFound();
  return <TemplateView template={loaded.template} timeZone={loaded.timeZone} />;
}
