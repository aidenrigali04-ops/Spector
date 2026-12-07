import { BackToClients } from "@/components/crm/client-record";

/**
 * A client address with no client behind it for this person: a mistyped link, a deleted client,
 * or another firm's. Each reads the same, so the page never confirms that a client exists.
 */
export default function ClientNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <h1 className="text-lg font-semibold text-ink">Client not found</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">This client doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <div className="mt-5">
        <BackToClients />
      </div>
    </div>
  );
}
