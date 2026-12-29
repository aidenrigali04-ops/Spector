import Link from "next/link";

/** The portal has no address until the firm's brand is published: how to, for whoever can. */
export function NotOpenYet({ canPublish }: { canPublish: boolean }) {
  return (
    <p className="text-sm text-muted">
      {canPublish ? (
        <>
          Your clients can sign in once your firm&apos;s brand is published: it gives the portal its address.{" "}
          <Link href="/settings/brand" className="rounded-sm font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current">
            Go to Brand
          </Link>
        </>
      ) : (
        "Clients can sign in once an owner or admin publishes the firm's brand."
      )}
    </p>
  );
}
