import { PageBody } from "./page-body";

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
  "/preferences": "Theme and default mode.",
  "/coverage": "What is checked, what isn't, and the limits.",
};

/**
 * A planned module's page until its phase builds it (the frame's header carries the name): in the shared
 * container, an empty state with what will be here and "Not built yet." Nothing here looks usable: no
 * form, no sample data, no button.
 */
export function ModulePlaceholder({ line }: { line: string }) {
  return (
    <PageBody>
      <div
        data-module-placeholder=""
        className="flex flex-col items-center gap-2 rounded-control border border-dashed border-border px-4 py-12 text-center"
      >
        <p className="text-small font-medium">{line}</p>
        <p className="text-small text-muted-foreground">Not built yet.</p>
      </div>
    </PageBody>
  );
}
