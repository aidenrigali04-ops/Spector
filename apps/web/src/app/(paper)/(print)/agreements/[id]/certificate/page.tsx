import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SignedCopy } from "@/components/agreements/signed-copy";
import { outsideCopyOn, signedCopyOn } from "@/server/agreements/queries";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Signed copy", robots: { index: false } };

/**
 * An agreement's signed copy and certificate of completion, on its own page with no sidebar so it prints clean:
 * "Print or save as PDF". One the reader can't see, or a draft, is a 404. With `?for=outside`, the copy to give
 * someone outside the firm, once it's completed.
 */
export default function SignedCopyPage({ params, searchParams }: PageProps<"/agreements/[id]/certificate">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ params, searchParams }: PageProps<"/agreements/[id]/certificate">) {
  await connection();
  const { id } = await params;
  const read = (await searchParams).for === "outside" ? outsideCopyOn : signedCopyOn;
  let loaded;
  try {
    loaded = await asViewer(async (q, viewer) => ({ copy: await read(q, viewer, id), timeZone: viewer.firm.timezone }));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load an agreement's signed copy:", error);
    throw error;
  }
  if (!loaded.copy) notFound();
  return <SignedCopy copy={loaded.copy} timeZone={loaded.timeZone} />;
}
