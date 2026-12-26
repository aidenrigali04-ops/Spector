"use client";

import { yearDate } from "@spector/core";
import { clsx } from "clsx";
import { ArrowLeftRight, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { findMergeCandidates, loadMergePreview, mergeRecords, type MergeLoad } from "@/app/(paper)/(app)/clients/merge-actions";
import type { DuplicateRecord, MergeObject, MergeSide } from "@/server/crm/merge";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Callout, Dialog, DialogClose, Input, Radios, Skeleton } from "../ui";
import { effectsText, isStop, mergeRows, movesText, nothingText, RATES_TEXT, stopText, takeFor, type Pick } from "./merge-rows";
import { valueText } from "./properties";
import { memberChoices } from "./record-custom";

/*
 * HubSpot's merge, for two clients or two people (Task 33): the two side by side, the kept one first, a row for
 * each value they hold differently with the kept record's picked unless it has none, what will move, and Merge.
 * Keep this one swaps them. Nothing changes until Merge; the other then goes to Recently deleted.
 */

export interface Merged {
  keptId: string;
  keptName: string;
  mergedId: string;
}

export function MergeSheet({
  object,
  pair,
  timeZone,
  onClose,
  onMerged,
}: {
  object: MergeObject;
  /** The kept record, then the other, to start from. */
  pair: [string, string];
  timeZone: string;
  onClose: () => void;
  onMerged: (merged: Merged) => void;
}) {
  const { notify } = useShell();
  const [load, setLoad] = useState<MergeLoad | null>(null);
  const [swapped, setSwapped] = useState(false);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [keep, other] = pair;

  useEffect(() => {
    let live = true;
    loadMergePreview({ object, keep, other })
      .catch((): MergeLoad => ({ ok: false, message: "Couldn't reach Spector. Check your connection and try again." }))
      .then((loaded) => {
        if (live) setLoad(loaded);
      });
    return () => {
      live = false;
    };
  }, [object, keep, other]);

  const preview = load?.ok ? load.preview : null;
  const [kept, gone] = useMemo((): [MergeSide, MergeSide] | [null, null] => {
    if (!preview) return [null, null];
    return swapped ? [preview.sides[1], preview.sides[0]] : preview.sides;
  }, [preview, swapped]);
  const rows = useMemo(() => (kept && gone && preview ? mergeRows(object, kept, gone, preview.defs) : []), [object, kept, gone, preview]);
  const choices = useMemo(() => memberChoices(preview?.members ?? []), [preview]);

  // What it comes to depends on which is kept. Null on a database that can't say yet.
  const effect = preview?.effects?.kept[swapped ? 1 : 0] ?? null;
  const turned = preview?.effects?.kept[swapped ? 0 : 1] ?? null;

  const noun = object === "client" ? "clients" : "people";
  // Two people at two clients may be two people: the database refuses it, so the sheet says so first.
  const apart = object === "person" && kept?.client && gone?.client && kept.client.id !== gone.client.id;
  const blocked = !preview?.canMerge
    ? "Only the firm's owners, admins and attorneys merge records."
    : apart
      ? `${kept!.name} works at ${kept!.client!.name} and ${gone!.name} at ${gone!.client!.name}. People at two clients aren't merged: they may be two people.`
      : effect && isStop(effect.opens)
        ? stopText(object, effect.opens, gone!.name, turned && !isStop(turned.opens) ? gone!.name : null)
        : null;

  const swap = () => {
    setSwapped((s) => !s);
    setPicks({});
    setRefused(null);
  };

  const merge = async () => {
    if (!kept || !gone || busy || blocked) return;
    setBusy(true);
    setRefused(null);
    const result = await mergeRecords({ object, keep: kept.id, other: gone.id, take: takeFor(rows, picks) }).catch(() => null);
    setBusy(false);
    if (!result) return setRefused("Couldn't reach Spector. Check your connection and try again.");
    if (!result.ok) return setRefused(result.message);
    notify(`Merged into ${kept.name}`);
    onMerged({ keptId: kept.id, keptName: kept.name, mergedId: gone.id });
  };

  const moves = kept && gone ? movesText(object, gone.counts) : null;
  const takesClient = object === "person" && kept && gone && !kept.client && gone.client;
  const changes = kept && effect && !blocked ? effectsText(object, kept.name, effect) : [];
  const rates = effect && kept && gone && (kept.counts.rates || gone.counts.rates) ? RATES_TEXT : null;

  return (
    <Dialog
      open
      width={760}
      onOpenChange={(next) => (next ? null : onClose())}
      title={`Merge ${noun}`}
      description="The kept record keeps its values unless you pick the other's. Everything on the other record moves to it."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" loading={busy} disabled={!kept || Boolean(blocked)} onClick={() => void merge()}>
            Merge
          </Button>
        </>
      }
    >
      {!load ? (
        <div className="flex flex-col gap-3" aria-label={`Loading the two ${noun}`}>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : !load.ok ? (
        <Callout tone="danger">{load.message}</Callout>
      ) : kept && gone ? (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SideCard side={kept} timeZone={timeZone} kept />
            <SideCard side={gone} timeZone={timeZone} onKeep={swap} />
          </div>

          {rows.length ? (
            <div className="flex flex-col divide-y divide-line rounded-md border border-line">
              {rows.map((r) => (
                <ValueRow
                  key={r.key}
                  label={r.label}
                  value={picks[r.key] ?? r.pick}
                  onChange={(pick) => setPicks((p) => ({ ...p, [r.key]: pick }))}
                  keptText={valueText(r.def, r.kept, choices)}
                  otherText={valueText(r.def, r.other, choices)}
                  disabled={!r.pickable}
                  note={r.note}
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">Their values match: there&apos;s nothing to pick.</p>
          )}

          <div className="flex flex-col gap-1 text-sm text-ink-2">
            <h3 className="font-medium text-ink">What happens</h3>
            <p>
              {moves ? `Moves to ${kept.name}: ${moves}.` : nothingText(object, gone.name)}
              {takesClient ? ` ${kept.name} takes ${gone.client!.name} as their client.` : null}
            </p>
            {rates ? <p>{rates}</p> : null}
            {changes.map((said) => (
              <p key={said}>{said}</p>
            ))}
            <p>{`${gone.name} goes to Recently deleted, where it can be restored for 90 days, without what moved.`}</p>
          </div>

          {blocked ? <Callout tone="warn">{blocked}</Callout> : null}
          {refused ? (
            <div role="alert">
              <Callout tone="danger">{refused}</Callout>
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}

function SideCard({ side, timeZone, kept, onKeep }: { side: MergeSide; timeZone: string; kept?: boolean; onKeep?: () => void }) {
  return (
    <div className={clsx("flex min-w-0 flex-col gap-1 rounded-md border p-3", kept ? "border-cta-line bg-cta-soft/40" : "border-line")}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate font-medium text-ink">{side.name}</p>
        {kept ? (
          <Badge tone="blue">Kept</Badge>
        ) : (
          <Button size="sm" variant="ghost" className="-mr-1.5 -mt-1 shrink-0 gap-1" onClick={onKeep}>
            <ArrowLeftRight aria-hidden className="size-3.5" />
            Keep this one
          </Button>
        )}
      </div>
      {side.detail ? <p className="truncate text-sm text-ink-2">{side.detail}</p> : null}
      <p className="text-xs text-muted">Added {yearDate(new Date(side.createdAt), new Date(), timeZone)}</p>
    </div>
  );
}

function ValueRow({
  label,
  value,
  onChange,
  keptText,
  otherText,
  disabled,
  note,
}: {
  label: string;
  value: Pick;
  onChange: (pick: Pick) => void;
  keptText: string;
  otherText: string;
  disabled: boolean;
  note: string | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 px-3 py-2.5 sm:grid-cols-[9rem_1fr]">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      <Radios
        aria-label={label}
        value={value}
        onValueChange={(v) => onChange(v as Pick)}
        className="grid! grid-cols-2 gap-3"
        options={[
          { value: "kept", label: <span className="break-words">{keptText}</span> },
          { value: "other", label: <span className="break-words">{otherText}</span>, disabled, hint: note ?? undefined },
        ]}
      />
    </div>
  );
}

/** A record's Actions, Merge: first which record to merge it with, by name, then the sheet with this one kept. */
export function MergePicker({
  object,
  id,
  name,
  timeZone,
  onClose,
  onMerged,
}: {
  object: MergeObject;
  id: string;
  name: string;
  timeZone: string;
  onClose: () => void;
  onMerged: (merged: Merged) => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<DuplicateRecord[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const listId = useId();
  const asked = useRef(0);

  useEffect(() => {
    const ask = ++asked.current;
    const timer = setTimeout(
      () => {
        findMergeCandidates({ object, query, exclude: id })
          .catch(() => [])
          .then((records) => {
            if (ask === asked.current) setFound(records);
          });
      },
      query ? 200 : 0,
    );
    return () => clearTimeout(timer);
  }, [object, query, id]);

  if (chosen) return <MergeSheet object={object} pair={[id, chosen]} timeZone={timeZone} onClose={onClose} onMerged={onMerged} />;

  const noun = object === "client" ? "client" : "person";
  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? null : onClose())}
      title={`Merge ${name} with…`}
      description={`Choose the other ${noun}. You'll compare the two before anything changes.`}
      footer={
        <DialogClose asChild>
          <Button>Cancel</Button>
        </DialogClose>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={object === "client" ? "Search clients" : "Search people"}
            aria-label={object === "client" ? "Search clients" : "Search people"}
            aria-controls={listId}
            className="pl-8"
          />
        </div>
        <ul id={listId} className="flex flex-col" aria-busy={found === null}>
          {found === null ? (
            <li className="px-2 py-2 text-sm text-muted">Searching…</li>
          ) : found.length ? (
            found.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setChosen(r.id)}
                  className="flex w-full min-w-0 flex-col items-start rounded-sm px-2 py-1.5 text-left hover:bg-surface focus-visible:bg-surface"
                >
                  <span className="max-w-full truncate text-sm font-medium text-ink">{r.name}</span>
                  {r.detail ? <span className="max-w-full truncate text-xs text-muted">{r.detail}</span> : null}
                </button>
              </li>
            ))
          ) : (
            <li className="px-2 py-2 text-sm text-muted">{query ? `No ${object === "client" ? "clients" : "people"} match “${query}”.` : `No other ${object === "client" ? "clients" : "people"} yet.`}</li>
          )}
        </ul>
      </div>
    </Dialog>
  );
}
