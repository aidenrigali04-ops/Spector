import { RecordNotFound } from "@/components/crm/record-frame";

/**
 * A person address with no one behind it for this reader: a mistyped link, someone deleted, or
 * another firm's contact. Each reads the same, so the page never confirms that a person exists.
 */
export default function PersonNotFound() {
  return <RecordNotFound title="Person not found">This person doesn&apos;t exist, or you don&apos;t have access to them.</RecordNotFound>;
}
