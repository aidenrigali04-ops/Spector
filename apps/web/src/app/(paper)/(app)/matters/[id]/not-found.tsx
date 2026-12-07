import { RecordNotFound } from "@/components/crm/record-frame";

/**
 * A matter address with no matter behind it for this person: a mistyped link, a deleted matter, or
 * another firm's. Each reads the same, so the page never confirms that a matter exists.
 */
export default function MatterNotFound() {
  return (
    <RecordNotFound title="This matter isn't available" back="matters">
      It doesn&apos;t exist, or you don&apos;t have access to it.
    </RecordNotFound>
  );
}
