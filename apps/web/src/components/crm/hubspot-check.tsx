"use client";

import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import type { HubspotPartResult, HubspotResult } from "@/server/crm/hubspot-import";
import { Callout, Checkbox } from "../ui";
import type { ReadyPart } from "./hubspot-plan";
import { counted, IMPORT_NOUN } from "./import-parts";

/*
 * What bringing them in will do: the import itself, taken back. The numbers first, then only what needs a look: names on
 * the other side of a matter, records that can't come in, and values that differ or don't fit.
 */

export interface Checked {
  ready: readonly ReadyPart[];
  result: HubspotResult;
  /** What follows once these are in. */
  left: readonly ReadyPart[];
}

/** How many of each kind of note are listed. */
const LISTED = 200;
const TITLE = { companies: "Companies", contacts: "Contacts" } as const;

export function HubspotCheck({ checked, rest, stopped, onMatch, leaveOut, onLeaveOut }: { checked: Checked; rest: string; stopped: boolean; onMatch: "fill" | "skip" | "update"; leaveOut: boolean; onLeaveOut: (out: boolean) => void }) {
  const parts = checked.result.parts.map((result, i) => ({ result, names: checked.ready[i]!.names, misfits: checked.ready[i]!.misfits }));
  const adverse = parts.flatMap(({ result, names }) => result.adverse.map((a) => ({ key: `${result.from}-${a.n}`, name: names.get(a.n) ?? "", matter: a.matter })));
  const properties = [...new Set(parts.flatMap((p) => p.result.properties))];
  return (
    <>
      {stopped ? (
        <Callout tone="info" title="Spector stopped to ask">
          The ones before these are in. {rest ? `Once you've chosen, the rest come in too: ${rest}.` : "These are the last."}
        </Callout>
      ) : rest ? (
        <Callout tone="info" title={`Up to ${checked.result.atOnce.toLocaleString("en-US")} new clients at a time`}>
          These are the first. The rest come in after them without another press: {rest}. Spector stops to ask you if a name is on the other side of a matter.
        </Callout>
      ) : null}
      {adverse.length ? (
        <Callout tone="warn" title={adverse.length === 1 ? "One name is on the other side of a matter" : `${adverse.length.toLocaleString("en-US")} names are on the other side of a matter`}>
          <ul className="flex flex-col gap-0.5">
            {adverse.slice(0, 20).map((a) => (
              <li key={a.key}>
                <span className="font-medium text-ink">{a.name}</span> is an adverse party in {a.matter}.
              </li>
            ))}
            {adverse.length > 20 ? <li>And {(adverse.length - 20).toLocaleString("en-US")} more.</li> : null}
          </ul>
          <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-ink">
            <Checkbox checked={leaveOut} onCheckedChange={(on) => onLeaveOut(on === true)} />
            {adverse.length === 1 ? "Leave it out" : "Leave them out"}
          </label>
        </Callout>
      ) : null}
      {parts.map(({ result, names, misfits }) => (
        <Part key={result.from} result={result} names={names} misfits={misfits} onMatch={onMatch} />
      ))}
      {properties.length ? (
        <section className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-ink">{properties.length === 1 ? "One new property" : `${properties.length} new properties`}</h2>
          <p className="text-sm text-ink-2">{properties.join(", ")}</p>
        </section>
      ) : null}
    </>
  );
}

function Part({ result, names, misfits, onMatch }: { result: HubspotPartResult; names: ReadyPart["names"]; misfits: ReadyPart["misfits"]; onMatch: "fill" | "skip" | "update" }) {
  const { counts, notes, differing, differingCount } = result;
  const name = (row: number) => names.get(row) ?? "";
  const said = (note: HubspotPartResult["notes"][number]): string => {
    if (note.namesake) return note.reason === "ambiguous" ? "Spector has someone of this name, with a different email or phone" : "Another contact has this name, with a different email. Only the first comes in";
    if (note.reason === "duplicate") return note.record_name && note.record_name !== name(note.n) ? `Already in Spector as ${note.record_name}` : "Already in Spector";
    if (note.reason === "unchanged") return "Already in Spector, with nothing to fill in";
    if (note.reason === "duplicate_in_file") {
      const first = name(Number(/\d+$/.exec(note.detail ?? "")?.[0]));
      return first && first !== name(note.n) ? `HubSpot has them twice. They come in once, as ${first}` : "HubSpot has them twice. They come in once";
    }
    return [note.column, note.detail ?? "Can't come in"].filter(Boolean).join(": ");
  };
  const list = (which: (note: HubspotPartResult["notes"][number]) => boolean) => notes.filter(which).map((x) => ({ key: String(x.n), name: name(x.n), said: said(x) }));
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-ink">{TITLE[result.from]}</h2>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
        {(
          [
            [counts.created, `new ${IMPORT_NOUN[result.object][counts.created === 1 ? 0 : 1]}`],
            [counts.updated, onMatch === "update" ? "updated" : "filled in"],
            [counts.skipped, "skipped"],
            [counts.refused, "can't come in"],
          ] as const
        ).map(([value, word]) => (
          <div key={word} className={clsx("bg-paper px-3 py-2.5 text-sm", value ? "text-ink" : "text-muted")}>
            <dt className="sr-only">{word}</dt>
            <dd>
              <span className="font-semibold tabular-nums">{value.toLocaleString("en-US")}</span> {word}
            </dd>
          </div>
        ))}
      </dl>
      {result.joined ? <p className="text-sm text-ink-2">{counted(result.joined, IMPORT_NOUN.person)} will be at their client.</p> : null}
      <Notes title="Can't come in" count={counts.refused} open items={list((x) => x.outcome === "refused")} />
      <Notes title="Someone else has this name" count={result.namesakes} open items={list((x) => x.namesake)} />
      <Notes
        title="Different in Spector, which stays as it is"
        count={differingCount}
        open
        items={differing.map((d) => ({ key: `${d.n}-${d.header}`, name: d.record ?? name(d.n), said: `${d.header}: Spector has ${d.spector}, HubSpot has ${d.hubspot}` }))}
      />
      <Notes
        title="Values that don't fit"
        count={misfits.length}
        items={misfits.slice(0, LISTED).map((m) => ({ key: `${m.n}-${m.header}`, name: name(m.n), said: `${m.header}: “${m.value}” ${m.kept === "cut" ? "is too long, so the start of it is kept" : "is left out"}` }))}
      />
      <Notes title="Skipped" count={counts.skipped - result.namesakes} items={list((x) => x.outcome === "skipped" && !x.namesake)} />
    </section>
  );
}

function Notes({ title, count, items, open: starts = false }: { title: string; count: number; items: readonly { key: string; name: string; said: string }[]; open?: boolean }) {
  const [open, setOpen] = useState(starts);
  const id = useId();
  if (!count) return null;
  return (
    <div className="rounded-md border border-line">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-surface/60">
        <ChevronRight aria-hidden className={clsx("size-4 text-icon transition-transform duration-[var(--dur-fast)]", open && "rotate-90")} />
        {title} <span className="font-normal text-muted tabular-nums">{count.toLocaleString("en-US")}</span>
      </button>
      {open ? (
        <div id={id} className="border-t border-line">
          <ul aria-label={title} className="max-h-80 divide-y divide-line overflow-y-auto">
            {items.map((x) => (
              <li key={x.key} className="flex flex-col gap-x-3 px-3 py-2 text-sm sm:flex-row">
                <span className="w-52 shrink-0 truncate font-medium text-ink">{x.name}</span>
                <span className="min-w-0 flex-1 break-words text-ink-2">{x.said}</span>
              </li>
            ))}
          </ul>
          {count > items.length ? <p className="border-t border-line px-3 py-2 text-xs text-muted">The first {items.length.toLocaleString("en-US")} are listed.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
