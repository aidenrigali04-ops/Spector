"use client";

import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";
import type { Member } from "@/server/crm/members";
import type { RecordRef, TimelineItem, TimelineKind, TimelinePage } from "@/server/crm/timeline";
import { Button, Segmented, Spinner } from "../ui";
import { FilterMenu } from "./quick-filters";
import { Timeline, timelineFilters } from "./timeline";

type Kind = "all" | TimelineKind;
type Load = "ready" | "loading" | "failed";

/** A page of the timeline, through the route: the first for a filter, or the one after `before`. */
async function readPage(target: RecordRef, kind: Kind, by: string | null, before: string | null, signal: AbortSignal): Promise<TimelinePage> {
  const params = new URLSearchParams({ object: target.object, id: target.id });
  if (kind !== "all") params.set("kind", kind);
  if (by) params.set("by", by);
  if (before) params.set("before", before);
  const res = await fetch(`/api/crm/timeline?${params}`, { cache: "no-store", headers: { accept: "application/json" }, signal });
  if (!res.ok) throw new Error(`The timeline answered ${res.status}`);
  return (await res.json()) as TimelinePage;
}

/**
 * The Activities tab, as HubSpot's: everything that happened, newest first, filtered by type or by
 * the colleague who logged it, fifty at a time with Show older activity. The pinned note sits on
 * top when it matches the filters. The first page comes with the record; the rest is read as asked.
 */
export function RecordActivities({
  target,
  first,
  pinned,
  members,
  timeZone,
}: {
  target: RecordRef;
  first: TimelinePage;
  pinned: TimelineItem | null;
  members: Member[];
  timeZone: string;
}) {
  const [kind, setKind] = useState<Kind>("all");
  const [by, setBy] = useState<string | null>(null);
  const [page, setPage] = useState<TimelinePage>(first);
  const [older, setOlder] = useState<TimelineItem[]>([]);
  const [next, setNext] = useState<string | null>(first.next);
  const [paged, setPaged] = useState(false);
  const [load, setLoad] = useState<Load>("ready");
  const [more, setMore] = useState<Load>("ready");
  const request = useRef<AbortController | null>(null);

  // A fresh first page from the server (after something was logged, changed or deleted) replaces
  // the unfiltered list; a filtered one is read again, so it never shows what's gone.
  const [shownFirst, setShownFirst] = useState(first);
  const [stale, setStale] = useState(0);
  if (shownFirst !== first) {
    setShownFirst(first);
    if (kind === "all" && by === null) {
      setPage(first);
      setOlder([]);
      setNext(first.next);
      setPaged(false);
    } else {
      setStale((n) => n + 1);
    }
  }

  const begin = () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    return controller;
  };

  useEffect(() => {
    if (!stale) return;
    const controller = begin();
    readPage(target, kind, by, null, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setPage(result);
        setOlder([]);
        setNext(result.next);
        setPaged(false);
      },
      // The list on screen stays; the next change or filter reads it again.
      () => {},
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a fresh first page reads the filter again
  }, [stale]);

  const choose = async (nextKind: Kind, nextBy: string | null) => {
    setKind(nextKind);
    setBy(nextBy);
    setOlder([]);
    setPaged(false);
    setMore("ready");
    const controller = begin();
    if (nextKind === "all" && nextBy === null) {
      setPage(first);
      setNext(first.next);
      setLoad("ready");
      return;
    }
    setLoad("loading");
    try {
      const result = await readPage(target, nextKind, nextBy, null, controller.signal);
      if (controller.signal.aborted) return;
      setPage(result);
      setNext(result.next);
      setLoad("ready");
    } catch {
      if (!controller.signal.aborted) setLoad("failed");
    }
  };

  const showOlder = async () => {
    if (!next) return;
    const controller = begin();
    setMore("loading");
    try {
      const result = await readPage(target, kind, by, next, controller.signal);
      if (controller.signal.aborted) return;
      setOlder((items) => [...items, ...result.items]);
      setNext(result.next);
      setPaged(true);
      setMore("ready");
    } catch {
      if (!controller.signal.aborted) setMore("failed");
    }
  };

  const pinShown = pinned && (kind === "all" || kind === "note") && (by === null || pinned.byId === by) ? pinned : null;
  const items = [...page.items, ...older].filter((i) => !(pinned && i.kind === pinned.kind && i.id === pinned.id));
  const colleague = by ? members.find((m) => m.id === by)?.name : null;
  const filters = timelineFilters(target.object);
  const empty = colleague
    ? `Nothing ${kind === "all" ? "" : `of this type `}logged by ${colleague}.`
    : filters.find((f) => f.value === kind)!.empty;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="scroll-quiet -mx-1 max-w-full overflow-x-auto px-1 pb-0.5">
          <Segmented
            aria-label="Show activity of one type"
            size="sm"
            value={kind}
            onValueChange={(value) => void choose(value, by)}
            options={filters.map((f) => ({ value: f.value, label: f.label }))}
          />
        </div>
        <FilterMenu
          label="Colleague"
          single
          options={members.map((m) => ({ value: m.id, label: m.name }))}
          selected={by ? [by] : []}
          onChange={(values) => void choose(kind, values[0] ?? null)}
        />
      </div>

      <div aria-busy={load === "loading"} className={clsx("transition-opacity duration-[var(--dur-fast)]", load === "loading" && "opacity-60")}>
        {load === "failed" ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-md border border-line px-4 py-5">
            <p className="text-sm text-ink">Couldn&apos;t load this activity.</p>
            <Button size="sm" onClick={() => void choose(kind, by)}>
              Try again
            </Button>
          </div>
        ) : (
          <Timeline items={items} pinned={pinShown} timeZone={timeZone} empty={empty} />
        )}
      </div>

      {load === "ready" && next ? (
        <div className="flex flex-col items-center gap-2">
          {more === "failed" ? (
            <p role="alert" className="text-sm text-ink">
              Couldn&apos;t load older activity.
            </p>
          ) : null}
          <Button onClick={() => void showOlder()} disabled={more === "loading"}>
            {more === "loading" ? (
              <>
                <Spinner />
                Loading…
              </>
            ) : more === "failed" ? (
              "Try again"
            ) : (
              "Show older activity"
            )}
          </Button>
        </div>
      ) : load === "ready" && paged ? (
        <p className="text-center text-sm text-muted">No older activity</p>
      ) : null}
    </div>
  );
}
