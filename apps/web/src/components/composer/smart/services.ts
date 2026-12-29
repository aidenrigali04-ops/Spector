"use client";

import { findTime } from "@/app/(paper)/(app)/calendar/actions";
import { useMember } from "@/components/shell/member";
import { connectTool, disconnectTool, toolStatuses } from "@/lib/integrations/actions";
import type { ToolConnections } from "@/lib/integrations/tools";
import { keepHubspotUpdated, lookAtHubspot, readHubspotUpdates } from "@/lib/integrations/updates-actions";
import type { PersonDay } from "@/lib/smart/day";
import { loadDocument, loadNames, searchNames, type ComposerDocument, type ComposerNames } from "@/lib/smart/load";
import type { NameEntry } from "@/lib/smart/names";
import type { ConflictHit } from "@/server/crm/conflicts";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

/*
 * What the member's box asks the firm: the names it may use, a document's text and headings, when people are busy, and
 * the conflict search. All of it as the signed-in member. Given to the box by the page it's on, so the box itself can
 * be shown with none of it: a plain text box that still sends.
 */
export interface SmartServices {
  /** Null until they've come, and where they can't be read. */
  names: ComposerNames | null;
  /** They've come, or won't. */
  settled: boolean;
  /** The names that hold what's typed after an @. */
  search: (q: string, signal: AbortSignal) => Promise<NameEntry[] | null>;
  document: (id: string) => Promise<ComposerDocument | null>;
  /** When these people are busy on a day; null when it can't be read. */
  day: (date: string, members: readonly string[]) => Promise<readonly PersonDay[] | null>;
  /** Every client, former client and party that shares a word with the name; null when the search failed. */
  conflicts: (name: string) => Promise<ConflictHit[] | null>;
  /** The member's own connections to their tools. Left out: every tool is still to come. */
  tools?: ToolConnections;
  /** Opens a page of the app. */
  open: (href: string) => void;
}

/** The names, kept while the page is open so a new chat has them at once, and read again when they've aged. */
let held: { whose: string; at: number; names: ComposerNames } | null = null;
const FRESH_MS = 30_000;

/** As much of a name as one search reads (server/crm/conflicts.ts): what comes after is not looked at. */
const SEARCHED = 200;

/** The name in pieces one search can read, cut between words. */
export function searchPieces(name: string): string[] {
  const pieces: string[] = [];
  let rest = name.trim();
  while (rest.length > SEARCHED) {
    const at = rest.lastIndexOf(" ", SEARCHED);
    const cut = at > 0 ? at : SEARCHED;
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut).trim();
  }
  return rest ? [...pieces, rest] : pieces;
}

async function searchConflicts(name: string): Promise<ConflictHit[] | null> {
  try {
    const read = await Promise.all(
      searchPieces(name).map(async (q) => {
        // A POST, so the name a firm is checking stays out of addresses and access logs.
        const res = await fetch("/api/crm/conflicts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q }) });
        return res.ok ? ((await res.json()) as { hits: ConflictHit[] }).hits : null;
      }),
    );
    // One that failed leaves names nobody looked up: the whole check didn't run.
    if (read.some((hits) => hits === null)) return null;
    return [...new Map(read.flatMap((hits) => (hits ?? []).map((h) => [JSON.stringify(h), h] as const))).values()];
  } catch {
    return null;
  }
}

async function readDay(date: string, members: readonly string[]): Promise<readonly PersonDay[] | null> {
  const read = await findTime(date, [...members]).catch(() => null);
  return read?.ok ? read.people : null;
}

const TOOLS: ToolConnections = {
  statuses: toolStatuses,
  connect: connectTool,
  disconnect: disconnectTool,
  updates: { hubspot: { read: readHubspotUpdates, keep: keepHubspotUpdated, look: lookAtHubspot } },
};

/** `on` false (a visitor, or chat off): nothing is asked, and the box has none of it. */
export function useSmartServices(on: boolean): SmartServices | undefined {
  const router = useRouter();
  const member = useMember();
  // Another person, or another of their firms, in the same tab: never the last one's names.
  const whose = on && member ? `${member.name}\n${member.firmName}\n${member.role}` : null;
  const [names, setNames] = useState<{ whose: string; names: ComposerNames } | null>(() => (held && held.whose === whose ? held : null));
  const [unread, setUnread] = useState<string | null>(null);

  useEffect(() => {
    if (!whose) return;
    if (held?.whose === whose && Date.now() - held.at < FRESH_MS) return;
    const asked = new AbortController();
    void loadNames(asked.signal).then((read) => {
      if (asked.signal.aborted) return;
      if (!read || !Array.isArray(read.entries)) return setUnread(whose);
      held = { whose, at: Date.now(), names: read };
      setNames(held);
    });
    return () => asked.abort();
  }, [whose]);

  const mine = names?.whose === whose ? names.names : null;
  return useMemo(
    () =>
      whose
        ? {
            names: mine,
            settled: mine !== null || unread === whose,
            search: (q, signal) => searchNames(q, signal),
            document: (id) => loadDocument(id),
            day: readDay,
            conflicts: searchConflicts,
            tools: TOOLS,
            open: (href) => router.push(href),
          }
        : undefined,
    [whose, mine, unread, router],
  );
}
