import { signsAsClient } from "@spector/core/agreements";
import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { Suspense } from "react";
import { SpectorWordmark } from "@/components/brand/logos";
import { AccessPrompt } from "@/components/agreements/signing/access-prompt";
import { SigningPage, SigningPageSkeleton } from "@/components/agreements/signing/signing-page";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { readAccessKey } from "@/server/agreements/access-cookie";
import { signingHost, signingLock, signingRetainer, signingView } from "@/server/agreements/signing";
import { portalOfLink } from "@/server/portal/client";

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
      <KeepsEarly>
        <Loader params={params} searchParams={searchParams} />
      </KeepsEarly>
    </Suspense>
  );
}

async function Loader({ params, searchParams }: Pick<PageProps<"/sign/[token]">, "params" | "searchParams">) {
  const [{ token }, { from }] = await Promise.all([params, searchParams]);
  // Every opening is read fresh (an agreement may have expired since): never prerendered.
  await connection();
  const key = await readAccessKey(token);
  const view = await signingView(token, key);
  if (!view) {
    // A link that asks for an access code this browser hasn't entered: the code first, nothing of the agreement.
    const lock = await signingLock(token);
    if (lock) return <AccessPrompt token={token} lock={lock} />;
    const sitting = await signingHost(token);
    return sitting ? <SittingOver host={sitting.name} agreementId={sitting.agreementId} /> : <NotALink />;
  }
  // Opened from the agreement's page in Spector (someone at the firm signing): the way back to it.
  const back = from === "spector" ? `/agreements/${view.agreement.id}` : null;
  // Opened from the firm's client portal: the way back to that.
  const portal = from === "portal" && !view.host ? await portalOfLink(token) : null;
  const retainer = signsAsClient(view.me.role_key) ? await signingRetainer(token, key, view.host !== null) : null;
  return <SigningPage token={token} view={view} retainer={retainer} back={back} portal={portal ? `/portal/${portal}` : null} />;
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

/**
 * A sitting to sign in person that has closed (its two hours are up, or the agreement or the person changed): on
 * the firm's device, so it speaks to the host and takes them back to the agreement.
 */
function SittingOver({ host, agreementId }: { host: string; agreementId: string }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <SpectorWordmark size={22} />
      <h1 className="text-lg font-semibold text-ink">This in-person signing has closed</h1>
      <p className="text-sm text-muted">
        Please hand the device back to {host}. To sign in person again, start it from the agreement&apos;s page; the link sent by
        message still works.
      </p>
      <Link href={`/agreements/${agreementId}`} className="text-sm font-medium text-cta hover:underline">
        Back to the agreement
      </Link>
    </main>
  );
}
