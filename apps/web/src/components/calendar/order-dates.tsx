"use client";

import { DATE_DOUBTS, shortDate, sortDates, type DatePart, type DateSource, type OrderDatesRead, type SortedDate } from "@spector/core";
import { Sparkles, Square } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { useAsking } from "@/components/ai/asking";
import { Button, Checkbox, Field, Select } from "@/components/ui";
import type { MatterDocument } from "@/server/calendar/order-dates";
import type { Movable } from "@/server/calendar/orders";

/*
 * The dates in one of the matter's documents, picked into an amended order (Calendar's AI, part 2). Every date the
 * document writes is listed with its sentence, and Spector says what each is for. The person ticks those that go into
 * the form below, where they can still be changed; the order then waits for approval as any other does.
 */

/** A date picked for the form: a new day for something on the calendar, or a new deadline. */
export interface PickedDate {
  /** Null for a new deadline. */
  event: string | null;
  title: string;
  date: string;
  source: DateSource;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const NEW = "new";

/** The sentence a date is from, with the date in bold where it's given, and a link to its page. */
export function DateSentence({ matterId, source, name, written }: { matterId: string; source: DateSource; name: string; written?: string }) {
  const said = flat(source.sentence);
  const at = written ? said.indexOf(written) : -1;
  return (
    <span className="block text-xs font-normal break-words whitespace-normal text-muted">
      “{at < 0 ? said : <>{said.slice(0, at)}<strong className="font-semibold text-ink-2">{written}</strong>{said.slice(at + written!.length)}</>}”{" "}
      <a href={`/matters/${matterId}/records/${source.file}?p=${source.page}`} target="_blank" rel="noreferrer" className="text-ink-2 underline underline-offset-2 hover:text-ink">
        {name}, page {source.page}
      </a>
    </span>
  );
}

export function DatesFromDocument({ matterId, documents, movable, today, onFill }: { matterId: string; documents: readonly MatterDocument[]; movable: readonly Movable[]; today: string; onFill: (picked: PickedDate[], document: MatterDocument) => void }) {
  const [chosen, setChosen] = useState<string | undefined>(documents.length === 1 ? documents[0]!.id : undefined);
  const [filled, setFilled] = useState<string | null>(null);
  const { asked, send, stop, dismiss } = useAsking<{ document: MatterDocument }, { read: OrderDatesRead }>(`calendar:order-dates:${matterId}`, (body) => (Array.isArray(body.dates) ? { read: body as unknown as OrderDatesRead } : null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => dismiss, []);
  const reply = asked?.document.id === chosen ? (asked?.reply ?? null) : null;
  const asking = reply?.status === "asking";
  const find = () => {
    const document = documents.find((d) => d.id === chosen);
    if (!document) return;
    setFilled(null);
    void send({ document }, "/api/calendar/order-dates", { matterId, fileId: document.id });
  };
  return (
    <section aria-labelledby="order-dates" className="flex flex-col gap-3">
      <div>
        <h3 id="order-dates" className="text-sm font-semibold text-ink-2">
          Read the dates from a document
        </h3>
        <p className="text-sm text-muted">
          {documents.length
            ? "Choose the order, or a letter that sets dates. Every date in it is listed with its sentence, and you pick which go in."
            : "Add the order to the matter's record, and its dates can be read from there."}
        </p>
      </div>
      {documents.length ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Document" className="min-w-0 grow sm:max-w-md">
            {({ id, describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={chosen}
                placeholder="Choose a document"
                onValueChange={(v) => {
                  dismiss();
                  setFilled(null);
                  setChosen(v);
                }}
                options={documents.map((d) => ({ value: d.id, label: d.name }))}
              />
            )}
          </Field>
          {asking ? (
            <Button type="button" onClick={stop}>
              <Square aria-hidden className="size-3 fill-current" />
              Stop
            </Button>
          ) : reply?.status === "read" || (reply?.status === "failed" && reply.final) ? null : (
            <Button type="button" disabled={!chosen} onClick={find}>
              <Sparkles aria-hidden className="size-3.5" />
              {reply ? "Try again" : filled ? "Find its dates again" : "Find its dates"}
            </Button>
          )}
        </div>
      ) : null}
      <p role="status" className="text-sm text-ink-2 empty:hidden">
        {asking ? "Reading the document…" : reply?.status === "stopped" ? "Stopped." : reply?.status === "failed" ? reply.message : filled}
      </p>
      {reply?.status === "read" ? (
        <Found
          key={reply.sendId}
          matterId={matterId}
          document={asked!.document}
          read={reply.read}
          movable={movable}
          today={today}
          onClose={dismiss}
          onFill={(picked) => {
            onFill(picked, asked!.document);
            dismiss();
            setFilled(`${plural(picked.length, "date")} filled in below. Check them, then prepare the changes.`);
          }}
        />
      ) : null}
    </section>
  );
}

const PARTS: { part: DatePart; title: string }[] = [
  { part: "moves", title: "On the calendar already" },
  { part: "adds", title: "New deadlines" },
  { part: "events", title: "Hearings and other events not on the calendar" },
];

function Found({ matterId, document, read, movable, today, onClose, onFill }: { matterId: string; document: MatterDocument; read: OrderDatesRead; movable: readonly Movable[]; today: string; onClose: () => void; onFill: (picked: PickedDate[]) => void }) {
  const dates = useMemo(() => sortDates(read.dates, movable, today), [read, movable, today]);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set(dates.filter((d) => d.sure).map((d) => d.at)));
  const [uses, setUses] = useState<Readonly<Record<number, string>>>(() => Object.fromEntries(dates.map((d) => [d.at, d.moves ?? NEW])));
  const names = new Map(movable.map((m) => [m.id, m]));
  /** An event has one new day: ticking another date for it takes the first one's tick away. */
  const settle = (at: number, use: string, on: boolean) => {
    setUses((all) => ({ ...all, [at]: use }));
    setTicked((all) => new Set([...[...all].filter((x) => x !== at && !(on && use !== NEW && uses[x] === use)), ...(on ? [at] : [])]));
  };
  const picked = dates.filter((d) => ticked.has(d.at) && d.date);
  const list = (of: SortedDate[]) => (
    <ul className="divide-y divide-line rounded-md border border-line">
      {of.map((d) => (
        <DateRow key={d.at} matterId={matterId} document={document} date={d} event={names.get(uses[d.at]!) ?? null} movable={movable} use={uses[d.at]!} on={ticked.has(d.at)} onSettle={(use, on) => settle(d.at, use, on)} />
      ))}
    </ul>
  );
  const rest = dates.filter((d) => d.part === "rest");
  const [unsaid, nothing] = [rest.filter((d) => d.use === null), rest.filter((d) => d.use !== null)];
  return (
    <div className="flex flex-col gap-4 rounded-md border border-line bg-surface p-4">
      {dates.length ? null : <p className="text-sm text-ink-2">No date is written in what was read of this document.</p>}
      {read.unsorted ? <p className="text-sm text-ink-2">{`${read.unsorted} The dates are listed all the same: tick those that go in, and say what each is for.`}</p> : null}
      {PARTS.map(({ part, title }) => {
        const its = dates.filter((d) => d.part === part);
        return its.length ? (
          <div key={part} className="flex flex-col gap-1.5">
            <h4 className="text-sm font-medium text-ink">{title}</h4>
            {part === "events" ? <Events matterId={matterId} document={document} dates={its} /> : list(its)}
          </div>
        ) : null;
      })}
      {unsaid.length ? (
        <div className="flex flex-col gap-1.5">
          <h4 className="text-sm font-medium text-ink">{read.unsorted ? "Dates still to come" : "Spector couldn't say what these are for"}</h4>
          {list(unsaid)}
        </div>
      ) : null}
      {nothing.length ? (
        <details>
          <summary className="w-fit cursor-pointer text-sm text-ink-2 hover:text-ink">{`${plural(nothing.length, "other date")} that ${nothing.length === 1 ? "sets" : "set"} nothing to come`}</summary>
          <div className="pt-1.5">{list(nothing)}</div>
        </details>
      ) : null}
      <NotAll read={read} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="primary" size="sm" disabled={!picked.length} onClick={() => onFill(picked.map((d) => ({ event: uses[d.at] === NEW ? null : uses[d.at]!, title: d.title, date: d.date!, source: { file: document.id, page: d.pageNo, sentence: d.sentence } })))}>
          {picked.length ? `Fill in ${plural(picked.length, "date")}` : "Fill in"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

/** What wasn't read, so that nobody takes the list for all of it. */
function NotAll({ read: { more, poor, upTo } }: { read: OrderDatesRead }) {
  const said = [
    more ? `${plural(more, "more date")} in this document ${more === 1 ? "isn't" : "aren't"} listed.` : null,
    poor.length ? `${poor.length === 1 ? "Page" : "Pages"} ${poor.join(", ")} ${poor.length === 1 ? "was" : "were"} hard to read: check ${poor.length === 1 ? "it" : "them"} for dates.` : null,
    upTo ? `Read as far as page ${upTo}. The document goes on after it.` : null,
  ].filter(Boolean);
  return said.length ? <p className="text-sm text-ink-2">{said.join(" ")}</p> : null;
}

function DateRow({ matterId, document, date: d, event, movable, use, on, onSettle }: { matterId: string; document: MatterDocument; date: SortedDate; event: Movable | null; movable: readonly Movable[]; use: string; on: boolean; onSettle: (use: string, on: boolean) => void }) {
  const id = useId();
  const day = d.date ? shortDate(d.date) : d.written;
  const there = event !== null && event.day === d.date;
  return (
    <li className="flex items-start gap-3 bg-paper px-3 py-2.5 first:rounded-t-md last:rounded-b-md">
      <Checkbox id={id} className="mt-0.5" checked={on && !there} disabled={!d.date || there} onCheckedChange={(v) => onSettle(use, v === true)} aria-describedby={`${id}-said`} />
      <div className="flex min-w-0 grow flex-col gap-1">
        <label htmlFor={id} className="text-sm break-words text-ink">
          <span className="font-medium">{event?.title ?? (d.title || "A date to name")}</span>
          <span className="text-ink-2 tabular-nums">
            {": "}
            {event && !there ? `${shortDate(event.day)} → ${day}` : day}
          </span>
        </label>
        <span id={`${id}-said`}>
          {there ? <span className="block text-xs text-ink-2">It&apos;s on the calendar for that day.</span> : null}
          {d.doubt ? <span className="block text-xs text-chip-warn-ink">{DATE_DOUBTS[d.doubt]}</span> : null}
          <DateSentence matterId={matterId} source={{ file: document.id, page: d.pageNo, sentence: d.sentence }} name={document.name} written={d.written} />
        </span>
      </div>
      {d.date && movable.length ? (
        <Select
          aria-label={`What ${day} is for`}
          className="w-36 shrink-0 sm:w-52"
          value={use}
          onValueChange={(v) => onSettle(v, on)}
          options={[{ value: NEW, label: "A new deadline" }, ...movable.map((m) => ({ value: m.id, label: m.title, hint: shortDate(m.day) }))]}
        />
      ) : null}
    </li>
  );
}

/** The kind an event starts as in the editor, where it can be changed. */
const kindOf = (title: string) => (/\bdepositions?\b/i.test(title) ? "deposition" : /\b(?:hearing|trial|conference|argument|status)\b/i.test(title) ? "hearing" : "meeting");

/** What's held on a day and isn't on the calendar: an order only adds deadlines, so it's made in the event editor. */
function Events({ matterId, document, dates }: { matterId: string; document: MatterDocument; dates: SortedDate[] }) {
  return (
    <ul className="divide-y divide-line rounded-md border border-line">
      {dates.map((d) => (
        <li key={d.at} className="flex items-start gap-3 bg-paper px-3 py-2.5 first:rounded-t-md last:rounded-b-md">
          <div className="flex min-w-0 grow flex-col gap-1">
            <p className="text-sm break-words text-ink">
              <span className="font-medium">{d.title || "An event to name"}</span>
              <span className="text-ink-2 tabular-nums">{`: ${d.date ? shortDate(d.date) : d.written}`}</span>
            </p>
            {d.doubt ? <span className="text-xs text-chip-warn-ink">{DATE_DOUBTS[d.doubt]}</span> : null}
            <DateSentence matterId={matterId} source={{ file: document.id, page: d.pageNo, sentence: d.sentence }} name={document.name} written={d.written} />
          </div>
          {d.date ? (
            <a
              href={`/calendar/event/new?${new URLSearchParams({ matter: matterId, kind: kindOf(d.title), start: d.date, allDay: "true", ...(d.title ? { title: d.title } : {}) })}`}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-sm text-cta-ink underline-offset-2 hover:underline"
            >
              Create the event
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
