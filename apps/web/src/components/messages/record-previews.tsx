"use client";

import { recordLink, splitLinks, type MessageRow, type RecordKind } from "@spector/core/messages";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { RecordIcon } from "@/components/brand/record-icon";
import { useShell } from "@/components/shell/shell-context";
import { recordPreviews, type RecordPreview } from "@/server/messages/actions";

export const RECORD_NAME: Record<RecordKind, string> = { client: "Client", matter: "Matter", document: "Document", event: "Event", invoice: "Invoice", meeting: "Meeting" };

/** Each record's own page. An event's is its card on the calendar, on the day it's next on. */
const PAGE: Record<RecordKind, string> = { client: "/clients", matter: "/matters", document: "/docs", event: "/messages/event", invoice: "/invoices", meeting: "/meetings" };

/**
 * Leads to a record: a client, a matter, a document or a meeting opens beside the conversation, an event or an invoice on its own
 * page. It's a link, so a new tab (⌘) gets any record's page.
 */
export function RecordLink({ kind, id, title, ...props }: { kind: RecordKind; id: string; title: string } & Omit<ComponentProps<typeof Link>, "href" | "onClick" | "title">) {
  const { openRecord } = useShell();
  return (
    <Link
      {...props}
      href={`${PAGE[kind]}/${id}`}
      prefetch={false}
      onClick={(e) => {
        if (kind === "event" || kind === "invoice" || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        openRecord({ kind, id, label: title });
      }}
    />
  );
}

const MAX_PER_MESSAGE = 3;

/** The Spector records a message links to, each once. */
export function recordHrefs(text: string): string[] {
  const seen = new Map<string, string>();
  for (const part of splitLinks(text)) {
    const r = part.type === "link" ? recordLink(part.href) : null;
    if (r && !seen.has(r.id)) seen.set(r.id, r.href);
  }
  return [...seen.values()].slice(0, MAX_PER_MESSAGE);
}

/** Previews for the links on screen, asked for as the viewer: a record they may not open never answers. */
export function useRecordPreviews(rows: MessageRow[]): ReadonlyMap<string, RecordPreview> {
  const [found, setFound] = useState<ReadonlyMap<string, RecordPreview>>(new Map());
  const asked = useRef(new Set<string>());
  const hrefs = useMemo(() => rows.flatMap((r) => (r.deletedAt || !r.bodyText.includes("://") ? [] : recordHrefs(r.bodyText))), [rows]);
  useEffect(() => {
    const next = [...new Set(hrefs)].filter((h) => !asked.current.has(h)).slice(-20);
    if (!next.length) return;
    for (const h of next) asked.current.add(h);
    void recordPreviews(next)
      .then((list) => list.length && setFound((m) => new Map([...m, ...list.map((p) => [p.href, p] as const)])))
      .catch(() => {
        for (const h of next) asked.current.delete(h);
      });
  }, [hrefs]);
  return found;
}

/** A record a message links to: what it's called, and a line about it. */
export function RecordCard({ preview: { href, kind, title, detail, mergedInto } }: { preview: RecordPreview }) {
  return (
    <RecordLink
      kind={kind}
      id={mergedInto ?? recordLink(href)!.id}
      title={title}
      className="mt-1 flex w-80 max-w-full items-center gap-2 rounded-md border border-line bg-card px-3 py-2 outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
    >
      <RecordIcon kind={kind} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-ink">{title}</span>
        <span className="block truncate text-xs text-muted">{detail ?? RECORD_NAME[kind]}</span>
      </span>
    </RecordLink>
  );
}

/** A record named in a message's words, by what it's called now. */
export function RecordChip({ kind, id, title }: { kind: RecordKind; id: string; title: string }) {
  return (
    <RecordLink kind={kind} id={id} title={title} className="rounded-sm bg-cta-soft px-0.5 font-medium text-cta-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
      <RecordIcon kind={kind} size={14} className="mr-0.5 inline align-[-0.125em]" />
      <span className="sr-only">{RECORD_NAME[kind]}: </span>
      {title}
    </RecordLink>
  );
}
