import Link from "next/link";
import { Button, EmptyState } from "@/components/ui";

/** A form's address with no form behind it: deleted, mistyped, or another firm's. Each reads the same. */
export default function FormNotFound() {
  return (
    <EmptyState
      title="Form not found"
      action={
        <Button asChild>
          <Link href="/clients/forms">See your forms</Link>
        </Button>
      }
    >
      It may have been deleted, or it isn&apos;t one of your firm&apos;s.
    </EmptyState>
  );
}
