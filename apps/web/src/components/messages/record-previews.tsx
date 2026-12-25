"use client";

import { recordLink, splitLinks, type MessageRow } from "@spector/core/messages";
import { Briefcase, Building2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { recordPreviews, type RecordPreview } from "@/server/messages/actions";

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

export function RecordCard({ preview }: { preview: RecordPreview }) {
  const { openRecord } = useShell();
  const id = recordLink(preview.href)!.id;
  const Icon = preview.kind === "matter" ? Briefcase : Building2;
  return (
    <button
      type="button"
      onClick={() => openRecord({ kind: preview.kind, id, label: preview.title })}
      className="mt-1 flex w-80 max-w-full items-center gap-2 rounded-md border border-line bg-card px-3 py-2 text-left outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon aria-hidden className="size-4 shrink-0 text-muted" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-ink">{preview.title}</span>
        <span className="block truncate text-xs text-muted">
          {preview.detail ?? (preview.kind === "matter" ? "Matter" : "Client")}
          <span className="sr-only">, opens in the preview</span>
        </span>
      </span>
    </button>
  );
}
