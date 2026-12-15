import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { SpectorWordmark } from "@/components/brand/logos";
import { SigningPage, SigningPageSkeleton } from "@/components/agreements/signing/signing-page";
import { signingView } from "@/server/agreements/signing";

/*
 * Where a recipient signs, from the link the firm sent them: no account, the link is who they are. Kept out of
 * search engines, and the link never leaves in a Referer header.
 */
export const metadata: Metadata = {
  title: "Review and sign",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SignPage({ params, searchParams }: PageProps<"/sign/[token]">) {
  return (
    <Suspense fallback={<SigningPageSkeleton />}>
      <Loader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ params, searchParams }: Pick<PageProps<"/sign/[token]">, "params" | "searchParams">) {
  const [{ token }, { from }] = await Promise.all([params, searchParams]);
  // Every opening is read fresh (an agreement may have expired since): never prerendered.
  await connection();
  const view = await signingView(token);
  if (!view) return <NotALink />;
  // Opened from the agreement's page in Spector (someone at the firm signing): the way back to it.
  const back = from === "spector" ? `/agreements/${view.agreement.id}` : null;
  return <SigningPage token={token} view={view} back={back} />;
}

/** A link that isn't one (mistyped, or from an agreement since removed): said plainly, nothing else shown. */
function NotALink() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <SpectorWordmark size={22} />
      <h1 className="text-lg font-semibold text-ink">This signing link isn&apos;t valid</h1>
      <p className="text-sm text-muted">
        Check you opened the whole link from the message you were sent. If it still doesn&apos;t open, ask whoever sent it for a
        new one.
      </p>
    </main>
  );
}
