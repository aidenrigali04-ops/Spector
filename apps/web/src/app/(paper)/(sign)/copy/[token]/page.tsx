import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { SpectorWordmark } from "@/components/brand/logos";
import { SignedCopy } from "@/components/agreements/signed-copy";
import { copyView } from "@/server/agreements/signing";
import { portalOfLink } from "@/server/portal/client";

/*
 * The signed copy for someone outside the firm who was only copied in, from the link the firm passed on once
 * everyone signed: the agreement and who signed it, nothing else. No account; the link is all there is. It can't
 * sign, and it never shows the trail, an address, or who else approved or was copied. Kept out of search engines,
 * and the link never leaves in a Referer header.
 */
export const metadata: Metadata = {
  title: "Signed copy",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function CopyPage({ params, searchParams }: PageProps<"/copy/[token]">) {
  return (
    <Suspense fallback={null}>
      <Loader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ params, searchParams }: Pick<PageProps<"/copy/[token]">, "params" | "searchParams">) {
  const [{ token }, { from }] = await Promise.all([params, searchParams]);
  // Read fresh every time (the agreement may have gone to the trash since): never prerendered.
  await connection();
  const view = await copyView(token);
  if (!view) return <NotALink />;
  const portal = from === "portal" ? await portalOfLink(token) : null;
  return <SignedCopy copy={view.copy} timeZone={view.timeZone} recipient portal={portal ? `/portal/${portal}` : null} />;
}

/** A link that isn't one (mistyped, or its agreement since removed): said plainly, nothing else shown. */
function NotALink() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <SpectorWordmark size={22} />
      <h1 className="text-lg font-semibold text-ink">This link isn&apos;t valid</h1>
      <p className="text-sm text-muted">
        Check you opened the whole link from the message you were sent. If it still doesn&apos;t open, ask whoever sent it for a new
        one.
      </p>
    </main>
  );
}
