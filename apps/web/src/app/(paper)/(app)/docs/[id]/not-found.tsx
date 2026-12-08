import { DocUnavailable } from "@/components/docs/doc-editor";

/**
 * A document address with no document behind it for this person: a mistyped link, a document removed
 * for good, or another firm's. Each reads the same, so the page never confirms that one exists.
 */
export default function DocumentNotFound() {
  return <DocUnavailable />;
}
