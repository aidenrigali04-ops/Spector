import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { DocEditor, DocLoadError } from "@/components/docs/doc-editor";
import { DocSkeleton } from "@/components/docs/doc-page";
import { aiFeatureOn, type AiFeature } from "@/lib/ai-features";
import { getDocument, type EditorDoc } from "@/server/docs/queries";

/*
 * A document's title names the tab from the editor itself, not from here: metadata is replaced on
 * every refresh, and a rename would blank the tab for a moment.
 */
export async function generateMetadata({ params }: PageProps<"/docs/[id]">): Promise<Metadata> {
  const { id } = await params;
  try {
    const doc = await getDocument(id);
    return { title: doc ? null : "Document not available" };
  } catch (error) {
    unstable_rethrow(error);
    return { title: "Docs" };
  }
}

/** A document, open in the editor. The title bar and the page have the same shape for every document, so they show at once. */
export default function DocumentPage({ params }: PageProps<"/docs/[id]">) {
  return (
    <Suspense fallback={<DocSkeleton />}>
      <DocumentLoader params={params} />
    </Suspense>
  );
}

async function DocumentLoader({ params }: Pick<PageProps<"/docs/[id]">, "params">) {
  const { id } = await params;
  let doc: EditorDoc | null;
  try {
    doc = await getDocument(id);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load a document:", error);
    return <DocLoadError />;
  }
  if (!doc) notFound();
  // One editor per document: its saves are the document's own (components/docs/doc-saves.ts).
  const on = (feature: AiFeature) => aiFeatureOn(process.env, feature);
  return <DocEditor key={doc.id} doc={doc} assistant={on("docs-read")} rewrite={on("docs-rewrite")} write={on("docs-write")} draft={on("docs-draft")} proofread={on("docs-proofread")} fill={on("docs-fill")} translate={on("docs-translate")} handOn={on("docs-hand-on")} commentSpector={on("docs-comments")} findings={on("docs-findings")} />;
}
