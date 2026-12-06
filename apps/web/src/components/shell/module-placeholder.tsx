import { Button } from "@/components/ui/button";
import { SquarePen } from "lucide-react";
import Link from "next/link";

/** One line on what each placement will do, by href. */
export const MODULE_LINES: Record<string, string> = {
  "/clients": "Client records, with their matters and checks.",
  "/matters": "Matters, with their team and who can see them.",
  "/documents": "Upload, search and draft documents.",
  "/templates": "Templates with merge fields and approved clauses.",
  "/agents": "Hand off a multi-step job and review each step.",
  "/review-tables": "Ask the same questions across many documents.",
  "/agreements": "Send documents for signature and track them.",
  "/invoicing": "Time entries, invoices and payments.",
  "/calendar": "Deadlines, court dates and bookings.",
  "/email": "Email filed to the right client and matter.",
  "/messages": "Channels for each client and matter.",
  "/meetings": "Notes and action items from recorded meetings, after consent.",
  "/settings": "Theme and default mode.",
  "/coverage": "What is checked, what isn't, and the limits.",
};

/**
 * A planned module's page until its phase builds it (the frame's header carries the name): one line on
 * what it will do, and "Not built yet." Nothing here looks usable: no form, no sample data, no button but New check.
 */
export function ModulePlaceholder({ line }: { line: string }) {
  return (
    <div data-module-placeholder="" className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 md:px-6">
      <div className="flex w-full max-w-[760px] flex-col items-start gap-4 py-16">
        <div className="flex flex-col gap-1">
          <p className="text-body">{line}</p>
          <p className="text-small text-muted-foreground">Not built yet.</p>
        </div>
        <Button asChild variant="outline" size="lg" className="mt-2 px-4 text-small">
          <Link href="/">
            <SquarePen aria-hidden />
            New check
          </Link>
        </Button>
      </div>
    </div>
  );
}
