"use client";

import Link from "next/link";
import { useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui";
import { formatWhen } from "../settings-ui";
import { makeAssistantLink, turnOffAssistantLink } from "./actions";

/*
 * Settings, Assistants: the member's links, newest first. A new link's address is shown once, right after it is
 * made (Spector keeps only a hash of it), with a button to copy it and where to paste it.
 */

export interface AssistantLink {
  id: string;
  madeAt: string;
  lastUsedAt: string | null;
}

const WHY = {
  full: (max: number) => `You have ${max} links, the most one person can have. Turn one off to make another.`,
  off: () => "Spector for assistants isn't turned on here yet.",
  failed: () => "Couldn't make a link. Try again.",
} as const;

export function AssistantLinks({ initial, max, timeZone }: { initial: AssistantLink[]; max: number; timeZone: string }) {
  const { notify } = useShell();
  const [links, setLinks] = useState(initial);
  const [fresh, setFresh] = useState<{ id: string; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const make = async () => {
    setBusy("make");
    const made = await makeAssistantLink().catch(() => ({ ok: false as const, why: "failed" as const }));
    setBusy(null);
    if (!made.ok) return notify(WHY[made.why](max));
    setLinks((l) => [made.link, ...l]);
    setFresh({ id: made.link.id, url: made.url });
    setCopied(false);
  };

  const turnOff = async (id: string) => {
    setBusy(id);
    const done = await turnOffAssistantLink(id).catch(() => ({ ok: false }));
    setBusy(null);
    if (!done.ok) return notify("Couldn't turn that link off. Try again.");
    setLinks((l) => l.filter((x) => x.id !== id));
    if (fresh?.id === id) setFresh(null);
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      notify("Select the link and copy it.");
    }
  };

  return (
    <div className="space-y-4">
      {fresh ? (
        <section aria-labelledby="new-link-title" className="rounded-lg border border-line bg-card px-4 py-4">
          <h2 id="new-link-title" className="text-sm font-medium text-ink">
            Your new link
          </h2>
          <p className="mt-0.5 max-w-[60ch] text-sm text-muted">Copy it now. It is shown this once, and anyone who has it can check drafts as you.</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start">
            <p className="min-w-0 flex-1 rounded-md border border-line bg-paper px-3 py-2 font-mono text-[13px] break-all text-ink select-all">{fresh.url}</p>
            <Button size="sm" onClick={() => void copy(fresh.url)}>
              {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
          <span aria-live="polite" className="sr-only">
            {copied ? "Copied." : ""}
          </span>
          <p className="mt-3 text-sm text-muted">
            Then paste it into your assistant&rsquo;s settings.{" "}
            <Link href="/connect#setup" className="font-medium text-ink underline underline-offset-4">
              See where it goes in ChatGPT, Claude and Cursor
            </Link>
            .
          </p>
        </section>
      ) : null}

      <ul aria-label="Your links" className="divide-y divide-line rounded-lg border border-line bg-card">
        {links.length === 0 ? <li className="px-4 py-3.5 text-sm text-muted">No links yet. Make one for each assistant you use.</li> : null}
        {links.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-6 px-4 py-3.5">
            <div className="min-w-0 text-sm">
              <p className="font-medium text-ink">Made {formatWhen(l.madeAt, timeZone)}</p>
              <p className="mt-0.5 text-muted">{l.lastUsedAt ? `Last used ${formatWhen(l.lastUsedAt, timeZone)}` : "Not used yet"}</p>
            </div>
            <Button size="sm" variant="ghost" className="text-danger" loading={busy === l.id} disabled={busy !== null} onClick={() => void turnOff(l.id)}>
              Turn off
            </Button>
          </li>
        ))}
      </ul>

      <Button loading={busy === "make"} disabled={busy !== null || links.length >= max} onClick={() => void make()}>
        Make a link
      </Button>
      {links.length >= max ? <p className="text-sm text-muted">{WHY.full(max)}</p> : null}
    </div>
  );
}
