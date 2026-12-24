"use client";

import { ConflictHitItem } from "@/components/crm/conflict-hits";
import { Button, FOCUS_RING, Spinner } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ConflictHit } from "@/server/crm/conflicts";
import { CircleCheck, TriangleAlert, X } from "lucide-react";
import { FunctionLogo } from "./function-logo";

/** A name being looked up, and what was found: undefined while it's looked up, null when the search failed. */
export interface ConflictSearch {
  name: string;
  hits: readonly ConflictHit[] | null | undefined;
}

/** The most the search gives back. */
const MOST = 50;

/** Under the box: a name against every client, former client and party. It says what it found, never that there is no conflict. */
export function ConflictResults({ search, onRetry, onClose }: { search: ConflictSearch; onRetry: () => void; onClose: () => void }) {
  const { name, hits } = search;
  return (
    <section aria-label={`Conflicts with ${name}`} className="flex animate-rise flex-col gap-2 rounded-2xl border border-line-strong bg-card p-4">
      <div className="flex items-center gap-3">
        <FunctionLogo fn="conflicts" size={24} />
        <h3 title={name} className="min-w-0 flex-1 truncate text-base font-semibold text-ink">
          {name}
        </h3>
        <button type="button" aria-label="Close" onClick={onClose} className={cn("tap-target inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-icon hover:bg-surface hover:text-ink", FOCUS_RING)}>
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <div role="status" className="text-sm">
        {hits === undefined ? (
          <p className="flex items-center gap-2 text-muted">
            <Spinner className="size-4" />
            Checking clients, former clients and parties
          </p>
        ) : hits === null ? (
          <p className="flex flex-wrap items-center gap-x-2 text-warn">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            The conflict check didn’t run.
            <Button variant="link" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </p>
        ) : hits.length === 0 ? (
          <p className="flex items-center gap-2 font-medium text-ok">
            <CircleCheck aria-hidden className="size-4 shrink-0" />
            No matches in clients, former clients or parties
          </p>
        ) : (
          <p className="flex items-center gap-2 font-medium text-warn">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            {hits.length >= MOST ? `${MOST} or more` : hits.length} possible {hits.length === 1 ? "conflict" : "conflicts"}
          </p>
        )}
      </div>
      {hits?.length ? (
        <ul className="scroll-quiet flex max-h-64 flex-col overflow-y-auto">
          {hits.map((h, i) => (
            <ConflictHitItem key={`${h.kind}:${h.id}:${h.matter?.number ?? ""}:${i}`} hit={h} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
