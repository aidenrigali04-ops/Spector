"use client";

import Link from "next/link";
import { buttonClass, EmptyState } from "@/components/ui";

/**
 * An address with no conversation behind it for this person: a mistyped link, or a channel or direct message they
 * can't read. Each reads the same, so the page never confirms that one exists.
 */
export default function ConversationNotFound() {
  return (
    <EmptyState
      title="This conversation isn't available"
      action={
        <Link href="/messages" className={buttonClass("secondary")}>
          Back to Messages
        </Link>
      }
    >
      It doesn&apos;t exist, or you don&apos;t have access to it.
    </EmptyState>
  );
}
