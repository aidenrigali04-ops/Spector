import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CopyRecord } from "@/components/profile/copy-record";
import { siteUrl } from "@/lib/site-url";
import { ownCopy } from "@/server/member-profiles";

export const metadata: Metadata = { title: "A version you published", robots: { index: false } };

/** One published version of the person's page, on a page with no sidebar so it prints clean. */
export default function CopyPage({ params }: PageProps<"/settings/profile/copies/[id]">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} />
    </Suspense>
  );
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function Loader({ params }: Pick<PageProps<"/settings/profile/copies/[id]">, "params">) {
  const { id } = await params;
  const found = UUID.test(id) ? await ownCopy(id) : null;
  if (!found) notFound();
  const { copy, timezone } = found;
  return <CopyRecord copy={copy} timezone={timezone} address={new URL(`/${copy.content.kind === "student" ? "interns" : "lawyers"}/${copy.slug}`, siteUrl()).toString()} />;
}
