"use client";

import type { WritePick } from "@spector/core/docs";
import { AtSign, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ChipSearchFailed, fetchChipRecords, SEARCH_FAILED } from "../docs/chip-menu";
import { SearchList } from "../docs/search-list";
import { FOCUS_RING, IconButton, Popover } from "../ui";

/*
 * Bringing a client, a matter or a document into a request to Spector (@): a button with a search under it, and what was
 * brought in, named beside the request. What each holds is read by the server, as the person asking may see it.
 */

/** Something brought in, with its name. */
export interface Brought extends WritePick {
  label: string;
}

const KINDS: Record<Brought["kind"], string> = { client: "Client", matter: "Matter", document: "Document" };
const isKind = (kind: string): kind is Brought["kind"] => kind in KINDS;

export function BringIn({
  open,
  onOpenChange,
  picked,
  max,
  disabled,
  onPick,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  picked: readonly Brought[];
  max: number;
  disabled?: boolean;
  onPick: (pick: Brought) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const full = picked.length >= max;
  return (
    <Popover
      open={open && !full && !disabled}
      onOpenChange={onOpenChange}
      label="Bring in a client, matter or document"
      className="w-80"
      onCloseAutoFocus={onCloseAutoFocus}
      trigger={
        <IconButton label={full ? `At most ${max} can be brought in` : "Bring in a client, matter or document (@)"} size="sm" disabled={full || disabled}>
          <AtSign aria-hidden />
        </IconButton>
      }
    >
      <Search picked={picked} onPick={onPick} />
    </Popover>
  );
}

type Found = { query: string; options: Brought[]; details: Map<string, string>; failed: string | null };

function Search({ picked, onPick }: { picked: readonly Brought[]; onPick: (pick: Brought) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    const later = setTimeout(
      () =>
        fetchChipRecords({ query, signal: stop.signal }).then(
          (all) => {
            const records = all.flatMap((r) => (isKind(r.kind) && r.id ? [{ kind: r.kind, id: r.id, label: r.label, detail: r.detail }] : []));
            setFound({ query, options: records, details: new Map(records.map((r) => [r.id, [KINDS[r.kind], r.detail].filter(Boolean).join(" · ")])), failed: null });
          },
          (err: unknown) => {
            if (!stop.signal.aborted) setFound({ query, options: [], details: new Map(), failed: SEARCH_FAILED[err instanceof ChipSearchFailed ? err.reason : "failed"] });
          },
        ),
      query ? 150 : 0,
    );
    return () => {
      clearTimeout(later);
      stop.abort();
    };
  }, [query]);
  const options = (found?.options ?? []).filter((o) => !picked.some((p) => p.id === o.id));
  return (
    <SearchList
      label="Clients, matters and documents"
      placeholder="Search clients, matters and documents"
      query={query}
      onQuery={setQuery}
      options={options.map((o) => ({ key: o.id, label: o.label, detail: found?.details.get(o.id) }))}
      onChoose={(id) => {
        const pick = options.find((o) => o.id === id);
        if (pick) onPick({ kind: pick.kind, id: pick.id, label: pick.label });
      }}
      empty={found?.failed ?? "Nothing found."}
      busy={found?.query !== query}
    />
  );
}

/** What was brought in, each with a way to take it out. */
export function BroughtIn({ picked, onRemove }: { picked: readonly Brought[]; onRemove?: (id: string) => void }) {
  if (!picked.length) return null;
  return (
    <ul aria-label="Brought in" className="flex flex-wrap gap-1.5">
      {picked.map((p) => (
        <li key={p.id} className="inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-surface py-0.5 pr-1 pl-2 text-xs text-ink-2">
          <span className="sr-only">{KINDS[p.kind]}: </span>
          <span className="truncate">{p.label}</span>
          {onRemove ? (
            <button type="button" aria-label={`Take out ${p.label}`} onClick={() => onRemove(p.id)} className={`shrink-0 rounded-sm p-0.5 text-icon hover:text-ink ${FOCUS_RING}`}>
              <X aria-hidden className="size-3" />
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
