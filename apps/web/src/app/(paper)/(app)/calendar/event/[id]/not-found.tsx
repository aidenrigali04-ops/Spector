"use client";

import Link from "next/link";
import { buttonClass, EmptyState } from "@/components/ui";

/**
 * An event address with no event behind it for this person: a mistyped link, a deleted event, or one they can't
 * read. Each reads the same, so the page never confirms that an event exists.
 */
export default function EventNotFound() {
  return (
    <EmptyState
      title="This event isn't available"
      action={
        <Link href="/calendar" className={buttonClass("secondary")}>
          Back to Calendar
        </Link>
      }
    >
      It was deleted, or you don&apos;t have access to it.
    </EmptyState>
  );
}
