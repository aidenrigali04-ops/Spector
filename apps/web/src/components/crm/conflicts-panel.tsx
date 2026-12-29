"use client";

import { changedAgo, CONFLICTS_STATUSES, exactTime, type ConflictsStatus } from "@spector/core";
import { clsx } from "clsx";
import { CircleCheck, Lock, TriangleAlert } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { checkConflicts, decideConflicts, type SearchResult } from "@/app/(paper)/(app)/matters/actions";
import type { SaveResult } from "@/app/(paper)/(app)/clients/property-actions";
import { VIEW_ONLY } from "@/lib/view-only";
import type { MatterConflictHit, MatterDetail } from "@/server/crm/matter-record";
import { Badge, Button, type BadgeTone } from "../ui";
import { ConflictHitItem } from "./conflict-hits";
import { ConflictRechecks, ConflictsHold } from "./conflict-rechecks";
import { PropertyHistory, propertyDef, useAnnounce, type PropertyChoices } from "./properties";
import { PARTY_ROLE } from "./record-parts";
import { AskFromConflicts } from "../access/access-ui";

/*
 * A matter's conflict search, as its review: where it stands, when the search last ran, what it
 * found under each name it searched, and the reviewer's call. A search puts the matter In review;
 * the reviewer marks it cleared, or a conflict. The status keeps its history, and the audit log keeps
 * each search with what it found.
 *
 * Walls: a reader sees only the hits they may read, and how many more there are. Someone who can't
 * see every party (one is behind a wall they're not on) neither searches nor clears: the panel says
 * who does. Someone who can't see every hit doesn't clear either. The database holds both rules.
 */

const TONE: Record<ConflictsStatus, BadgeTone> = { not_started: "neutral", in_review: "warn", cleared: "ok", conflict: "danger" };
const WORD = Object.fromEntries(CONFLICTS_STATUSES.map((s) => [s.value, s.label])) as Record<ConflictsStatus, string>;
const GONE = "This matter was deleted, or you no longer have access to it.";
const WALLED = "Your search wasn't run: part of this matter is behind a wall you're not on.";

type Group = { query: string; as: MatterConflictHit["as"]; hits: MatterConflictHit[] };

/** The hits under the name that found them, in the order the names were searched. */
function byName(hits: MatterConflictHit[]): Group[] {
  const groups: Group[] = [];
  for (const hit of hits) {
    const group = groups.find((g) => g.query === hit.query && g.as === hit.as);
    if (group) group.hits.push(hit);
    else groups.push({ query: hit.query, as: hit.as, hits: [hit] });
  }
  return groups;
}

const found = (n: number) => (n ? `${n} possible ${n === 1 ? "conflict" : "conflicts"}` : "no possible conflicts");

export function ConflictsPanel({
  matter,
  choices,
  timeZone,
  readOnly = false,
}: {
  matter: MatterDetail;
  choices: PropertyChoices;
  timeZone: string;
  /** A deleted matter's: the search and the decision wait for it to be restored. */
  readOnly?: boolean;
}) {
  const announce = useAnnounce();
  const [, startTransition] = useTransition();
  const [doing, setDoing] = useState<"search" | ConflictsStatus | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const status = useRef<HTMLElement>(null);
  const def = propertyDef("matter", "conflicts_status");
  const searched = matter.conflictsCheckedAt !== null;
  // A name joined the search after it ran: the next search comes before any clearing.
  // On hold, the hold says what's next: the reviewer decides first.
  const stale = matter.conflictsStale && !matter.conflictsOnHold;
  const current = matter.conflictsStatus;
  // A party is behind a wall this person isn't on: someone who can see every party searches and clears.
  const walled = !matter.seesEveryParty;
  // A search by someone who can't see every hit would drop the ones they can't see, so the database
  // refuses it: only someone who can see them searches again.
  const behindWall = walled || matter.conflictsHidden > 0;
  // A cleared matter stays cleared until somebody searches again, so there's no clearing to hold back.
  const before = current === "cleared" ? "" : " before conflicts can be cleared";
  const canClear = searched && !stale && !walled && matter.conflictsHidden === 0 && (current === "in_review" || current === "conflict");

  const search = () => {
    if (doing) return;
    setDoing("search");
    setFailure(null);
    startTransition(async () => {
      let result: SearchResult;
      try {
        result = await checkConflicts(matter.id);
      } catch {
        result = { ok: false, reason: "failed" };
      }
      setDoing(null);
      if (result.ok) announce(`Search finished: ${found(result.hits)}`);
      else setFailure(result.reason === "missing" ? GONE : result.reason === "partial" ? WALLED : result.reason === "view_only" ? VIEW_ONLY.matter : "Couldn't run the conflict search. Try again.");
    });
  };

  const decide = (value: "cleared" | "conflict") => {
    if (doing) return;
    setDoing(value);
    setFailure(null);
    startTransition(async () => {
      let result: SaveResult;
      try {
        result = await decideConflicts({ id: matter.id, expected: current, value });
      } catch {
        result = { ok: false, reason: "failed", message: "Couldn't save. Try again." };
      }
      setDoing(null);
      // The button pressed goes once it's done: the keyboard goes to the status it set.
      status.current?.focus();
      if (result.ok) announce(value === "cleared" ? "Conflicts cleared" : "Marked as a conflict");
      else if (result.reason === "changed") {
        const ago = result.at ? ` ${changedAgo(new Date(result.at), new Date(), timeZone)}` : "";
        const to = typeof result.value === "string" ? ` to ${WORD[result.value as ConflictsStatus] ?? result.value}` : "";
        setFailure(`${result.by ?? "Someone else"} changed the status${to}${ago}. Yours wasn't saved.`);
      } else setFailure(result.message);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <dl className="flex flex-col gap-3">
        <div className="min-w-0">
          <dt className="text-xs text-muted">Status</dt>
          <dd className="mt-0.5 flex min-h-6 items-center gap-1">
            <span ref={status} tabIndex={-1} className="rounded-sm outline-none focus-visible:shadow-focus">
              <Badge tone={TONE[current]}>{WORD[current]}</Badge>
            </span>
            <PropertyHistory object="matter" id={matter.id} def={def} choices={choices} timeZone={timeZone} className="ml-auto" />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted">Last search</dt>
          <dd className="mt-0.5 text-sm text-ink tabular-nums">
            {matter.conflictsCheckedAt ? <time dateTime={matter.conflictsCheckedAt}>{exactTime(new Date(matter.conflictsCheckedAt), timeZone)}</time> : "Never"}
          </dd>
        </div>
      </dl>

      <ConflictsHold matter={matter} />
      <ConflictRechecks matter={matter} timeZone={timeZone} readOnly={readOnly} />

      {walled ? (
        <p className={clsx("flex items-start gap-1.5 text-sm", stale ? "font-medium text-warn" : "text-ink-2")}>
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
          {stale
            ? `Parties or their names changed after the last search, and one is behind a wall you're not on. Someone who can see every party searches again${before}.`
            : "A party on this matter is behind a wall you're not on. Someone who can see every party runs its conflict search and clears it."}
        </p>
      ) : stale ? (
        <p className="flex items-start gap-1.5 text-sm font-medium text-warn">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {behindWall
            ? `Parties or their names changed after the last search. Someone who can see everything it found searches again${before}.`
            : `Parties or their names changed after the last search. Search again${current === "cleared" ? "" : " before clearing"}.`}
        </p>
      ) : null}
      {searched ? (
        <Results matterId={matter.id} hits={matter.conflictsHits} hidden={matter.conflictsHidden} clearedBySomeoneElse={!walled} />
      ) : (
        <p className="text-xs text-muted">Searches every name of the client and each party across the firm&apos;s records.</p>
      )}

      {/* The reviewer's call comes first, neither one favored; searching again is the quieter way. Each
          button keeps its place as the others come and go, so the one pressed keeps the keyboard. */}
      {readOnly ? null : (
        <div data-conflicts-actions className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {canClear ? (
            <Button size="sm" loading={doing === "cleared"} onClick={() => decide("cleared")}>
              Mark cleared
            </Button>
          ) : null}
          {searched && (current === "in_review" || current === "cleared") ? (
            <Button size="sm" loading={doing === "conflict"} onClick={() => decide("conflict")}>
              Mark conflict
            </Button>
          ) : null}
          {behindWall ? null : (
            <Button size="sm" variant={searched && !stale ? "link" : "secondary"} loading={doing === "search"} onClick={search}>
              {searched ? "Search again" : "Run conflict search"}
            </Button>
          )}
        </div>
      )}
      {failure ? (
        <p role="alert" className="text-xs text-danger">
          {failure}
        </p>
      ) : null}
    </div>
  );
}

/**
 * `hidden`: how many more the search found that this reader can't read. They count, so the number
 * matches the board's; `clearedBySomeoneElse` says who clears when that keeps this reader from it.
 */
function Results({
  matterId,
  hits,
  hidden,
  clearedBySomeoneElse,
}: {
  matterId: string;
  hits: MatterConflictHit[];
  hidden: number;
  clearedBySomeoneElse: boolean;
}) {
  const total = hits.length + hidden;
  if (!total) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-ok">
        <CircleCheck aria-hidden className="size-4 shrink-0" />
        No possible conflicts found.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-1.5 text-sm font-medium text-warn">
        <TriangleAlert aria-hidden className="size-4 shrink-0" />
        {total} possible {total === 1 ? "conflict" : "conflicts"}
      </p>
      {byName(hits).map((g) => (
        <div key={`${g.as}:${g.query}`} className="rounded-md border border-line px-2.5 pt-2 pb-1">
          <p className="text-xs text-muted">
            {g.as === "earlier" ? (
              "Found by an earlier search"
            ) : (
              <>
                <span className="font-medium text-ink-2">{g.query}</span>, {g.as === "client" ? "the client" : PARTY_ROLE[g.as].toLowerCase()}
              </>
            )}
          </p>
          <ul aria-label={g.as === "earlier" ? "Matches from an earlier search" : `Matches for ${g.query}`} className={clsx("flex flex-col", g.hits.length > 4 && "max-h-56 overflow-y-auto")}>
            {g.hits.map((h, i) => (
              <ConflictHitItem key={`${h.kind}:${h.id}:${h.matter?.number ?? ""}:${i}`} hit={h} />
            ))}
          </ul>
        </div>
      ))}
      {hidden ? (
        <p className="flex items-start gap-1.5 text-xs text-muted">
          <Lock aria-hidden className="mt-px size-3.5 shrink-0" />
          {hits.length ? `${hidden} more ${hidden === 1 ? "is" : "are"}` : hidden === 1 ? "It's" : "They're"} on records behind a wall you&apos;re not on.
          {clearedBySomeoneElse ? " Someone who can see them searches again and clears conflicts." : null}{" "}
          <AskFromConflicts matterId={matterId} />
        </p>
      ) : null}
    </div>
  );
}
