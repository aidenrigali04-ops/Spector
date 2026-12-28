"use client";

import { Copy, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useId, type ReactNode } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui";

/*
 * One of the firm's public pages in its brand: its link, to put on the firm's website or send to someone. It's at the
 * published portal address, so it appears once the brand is published. Spector sends nothing itself: the link is
 * copied, as the Agreements Outbox copies a signing link.
 */
function PublicLink({ title, path, copied, open, children }: { title: string; path: string; copied: string; open: string; children: ReactNode }) {
  const heading = useId();
  const { notify } = useShell();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      notify(copied);
    } catch {
      notify("Couldn't copy the link. Open it and copy its address instead.");
    }
  };
  return (
    <section aria-labelledby={heading} className="mb-8 rounded-lg border border-line bg-paper p-4">
      <h2 id={heading} className="text-sm font-semibold text-ink">
        {title}
      </h2>
      <p className="mt-1 text-sm text-muted">{children}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded bg-surface px-2 py-1 text-sm text-ink-2">{path}</code>
        <Button size="sm" onClick={() => void copy()}>
          <Copy aria-hidden />
          Copy link
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <a href={path} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden />
            {open}
          </a>
        </Button>
      </div>
    </section>
  );
}

/** The public intake form (Phase 3, Slice 1). */
export const IntakeLink = ({ address }: { address: string }) => (
  <PublicLink title="Intake form" path={`/intake/${address}`} copied="Intake form link copied" open="Open form">
    A public form in your brand. Each inquiry becomes a lead in Clients, with a conflict search on every name given for you to review. Choose what it asks in{" "}
    <Link href="/clients/forms" className="font-medium text-cta-ink underline-offset-2 hover:underline">
      Forms
    </Link>
    .
  </PublicLink>
);

/** Where clients sign in (Phase 3, Slice 3). The link alone lets nobody in: a lawyer gives each person access. */
export const PortalLink = ({ address }: { address: string }) => (
  <PublicLink title="Client portal" path={`/portal/${address}`} copied="Client portal link copied" open="Open portal">
    Where clients sign in to see the agreements sent to them and the updates you send through the portal. Give each person access on their client&apos;s
    record.
  </PublicLink>
);
