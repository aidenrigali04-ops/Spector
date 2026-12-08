import { RecordNotFound } from "@/components/crm/record-frame";

/**
 * A client address with no client behind it for this person: a mistyped link, a deleted client,
 * or another firm's. Each reads the same, so the page never confirms that a client exists.
 */
export default function ClientNotFound() {
  return <RecordNotFound title="Client not found">This client doesn&apos;t exist, or you don&apos;t have access to it.</RecordNotFound>;
}
