"use client";

import { Copy, ExternalLink } from "lucide-react";
import { useShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui";

/*
 * The firm's public intake form (Phase 3, Slice 1): its link, to put on the firm's website or send to someone. It
 * opens at the published portal address, so it appears once the brand is published. Spector sends nothing itself:
 * the link is copied, as the Agreements Outbox copies a signing link.
 */
export function IntakeLink({ address }: { address: string }) {
  const { notify } = useShell();
  const path = `/intake/${address}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      notify("Intake form link copied");
    } catch {
      notify("Couldn't copy the link. Open the form and copy its address instead.");
    }
  };
  return (
    <section aria-labelledby="intake-link-heading" className="mb-8 rounded-lg border border-line bg-paper p-4">
      <h2 id="intake-link-heading" className="text-sm font-semibold text-ink">
        Intake form
      </h2>
      <p className="mt-1 text-sm text-muted">
        A public form in your brand. Each inquiry becomes a lead in Clients, with a conflict search on every name given for you to review.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded bg-surface px-2 py-1 text-sm text-ink-2">{path}</code>
        <Button size="sm" onClick={() => void copy()}>
          <Copy aria-hidden />
          Copy link
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <a href={path} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden />
            Open form
          </a>
        </Button>
      </div>
    </section>
  );
}
