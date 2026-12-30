"use client";

import { sameValue, zonedParts, type LogChange, type LogDraft, type PropertyValue } from "@spector/core";
import type { ProposedTask } from "@spector/core/meetings";
import { Sparkles, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { LogParts } from "@/app/(paper)/(app)/clients/activity-actions";
import type { RecordRef } from "@/server/crm/timeline";
import { useAsking } from "../ai/asking";
import { SpectorMark } from "../brand/logos";
import { Badge, Button, Checkbox, IconButton, Input, Radios, Segmented, Select, Textarea } from "../ui";
import { amountText, dateOnly } from "./record-words";

/*
 * Rough notes of a call or a meeting, tidied as it's logged (M1, Slice 6): the notes written out, with what was typed one
 * press away, and under them the tasks and the changes to what's on file they hold. Each is ticked or not, and can be
 * changed first; one that would replace something starts unticked. Nothing is saved until the call is logged, all at
 * once (`logWithParts`), and the line above its button names what goes with it.
 */

type Read = Extract<LogDraft, { status: "read" }>;

interface TaskPart {
  on: boolean;
  title: string;
  owner: string;
  /** A day, or "" for none. */
  day: string;
  item: ProposedTask;
}
interface ChangePart {
  on: boolean;
  /** Which of the values the notes give: 0 is the first. */
  pick: number;
  change: LogChange;
}

/** What was read, and what the person has made of it. */
export interface Tidied {
  draft: Read;
  /** What it was read from (`readFrom`): it may have changed since. */
  of: string;
  showing: "tidied" | "typed";
  /** The notes that aren't showing: as typed, or tidied. */
  other: string;
  tasks: TaskPart[];
  changes: ChangePart[];
}

/** What of the sheet the reading rests on. */
export interface TidyAsk {
  target: RecordRef;
  matterId: string | null;
  personId: string | null;
  at: string;
  title: string;
}
type Kind = "call" | "meeting";

const readFrom = (notes: string, ask: TidyAsk, timeZone: string) => JSON.stringify([notes.trim(), zonedParts(new Date(ask.at), timeZone).date, ask.matterId, ask.personId]);

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const list = (words: string[]) => new Intl.ListFormat("en-US").format(words);

/** "Send the receipts", said of whoever promised it: "Marcus: send the receipts". */
const titleOf = ({ whose, who, text }: ProposedTask) => (whose === "client" && who ? `${who}: ${/^\p{Lu}\p{Ll}/u.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text}` : text).slice(0, 300);

const valuesOf = (c: LogChange) => [c, ...(c.others ?? [])];
const isEmpty = (v: PropertyValue) => v === null || v === "" || (Array.isArray(v) && !v.length);

/** The notes as they'll show, and what goes with them, from an answer. `body` is what's in the box now. */
export function tidiedFrom(draft: Read, of: string, body: string, viewerId: string, timeZone: string): { body: string; tidied: Tidied } {
  const today = zonedParts(new Date(), timeZone).date;
  return {
    body: draft.note?.text ?? body,
    tidied: {
      draft,
      of,
      showing: draft.note ? "tidied" : "typed",
      other: body,
      tasks: draft.tasks.map((item) => ({ on: true, title: titleOf(item), owner: item.owner?.id ?? viewerId, day: item.due?.day && item.due.day >= today ? item.due.day : "", item })),
      // Something on file is replaced, one of two answers chosen, and a fee or another amount of money set, only by a person.
      changes: draft.changes.map((change) => ({ on: isEmpty(change.was) && !change.others?.length && change.type !== "money", pick: 0, change })),
    },
  };
}

/** The notes as they were typed, whichever are showing. */
const typedOf = (body: string, tidied: Tidied | null) => (tidied?.showing === "tidied" ? tidied.other : body);

/** What's ticked, as it's saved, and the row each came from. */
export function partsOf(tidied: Tidied | null): { parts: LogParts; rows: { task: number[]; change: number[] } } {
  const rows = { task: [] as number[], change: [] as number[] };
  const parts: LogParts = { tasks: [], changes: [] };
  tidied?.tasks.forEach((t, i) => {
    if (!t.on) return;
    rows.task.push(i);
    parts.tasks.push({ title: t.title, day: t.day || null, assigneeId: t.owner, commitment: t.item.whose });
  });
  tidied?.changes.forEach(({ on, pick, change }, i) => {
    if (!on) return;
    rows.change.push(i);
    parts.changes.push({ object: change.object, id: change.id, property: change.property, expected: change.was, value: valuesOf(change)[pick]!.value });
  });
  return { parts, rows };
}

/** "with 2 tasks and 1 change", or null when it's only the call. */
export function withParts({ tasks, changes }: LogParts): string | null {
  const said = [...(tasks.length ? [count(tasks.length, "task")] : []), ...(changes.length ? [count(changes.length, "change")] : [])];
  return said.length ? `with ${list(said)}` : null;
}

/** "Saves the call, 2 tasks, and a new phone number for Marcus Hale", or null when it's only the call. */
export function savesLine(kind: Kind, tidied: Tidied | null): string | null {
  const tasks = tidied?.tasks.filter((t) => t.on).length ?? 0;
  const changed = new Map<string, { of: string; labels: string[] }>();
  for (const { on, change } of tidied?.changes ?? []) {
    if (!on) continue;
    const its = changed.get(change.id) ?? { of: change.of, labels: [] };
    // A firm's own property keeps the name the firm gave it.
    its.labels.push(change.property.startsWith("properties.") ? change.label : change.property === "phone" ? "phone number" : change.label.toLowerCase());
    changed.set(change.id, its);
  }
  if (!tasks && !changed.size) return null;
  return `Saves the ${list([kind, ...(tasks ? [count(tasks, "task")] : []), ...[...changed.values()].map((c) => `a new ${list(c.labels)} for ${c.of}`)])}.`;
}

const SAYS: Record<Exclude<LogDraft["status"], "read">, string> = {
  empty: "There's nothing in the notes yet.",
  unbacked: "Spector couldn't show where what it wrote comes from, so your notes are as you typed them.",
  refused: "Spector couldn't read these notes.",
};

export interface PartError {
  kind: "task" | "change";
  /** Its row. */
  at: number;
  message: string;
}

export function LogTidy({
  kind,
  ask,
  body,
  tidied,
  onRead,
  onChange,
  members,
  viewerId,
  timeZone,
  error,
}: {
  kind: Kind;
  ask: TidyAsk;
  /** What's in the notes box. */
  body: string;
  tidied: Tidied | null;
  onRead: (draft: Read, of: string) => void;
  /** Another part ticked or changed, or the other notes shown: then `body` goes in the box. */
  onChange: (tidied: Tidied, body?: string) => void;
  members: { id: string; name: string }[];
  viewerId: string;
  timeZone: string;
  error: PartError | null;
}) {
  const { asked, now, send, stop, dismiss } = useAsking<object, { draft: LogDraft }>(`${viewerId}:${ask.target.object}:${ask.target.id}:${kind}:log`, (got) => (typeof got.status === "string" ? { draft: got as unknown as LogDraft } : null));
  // Closing the sheet stops the reading, and nothing of it waits for the next one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => dismiss, []);

  const typed = typedOf(body, tidied);
  const note = tidied?.draft.note ?? null;
  const reply = asked?.reply;
  const asking = reply?.status === "asking";
  // What the last answer was to. A refusal stands only for that: with a name taken out of the notes, they can be read.
  const [askedOf, setAskedOf] = useState("");
  const asks = JSON.stringify([ask.title, readFrom(typed, ask, timeZone)]);
  const refused = reply?.status === "failed" && reply.final && askedOf === asks;
  const read = async () => {
    if (asking) return;
    setAskedOf(asks);
    const of = readFrom(typed, ask, timeZone);
    await send({}, "/api/crm/log-notes", { kind, ...ask, notes: typed });
    const answer = now()?.reply;
    if (answer?.status === "read" && answer.draft.status === "read") onRead(answer.draft, of);
  };

  if (!typed.trim() && !tidied) return null;
  const stale = tidied !== null && tidied.of !== readFrom(typed, ask, timeZone);
  // Read again, the tidied notes are written afresh: not over changes made to them.
  const rewritten = tidied?.showing === "tidied" && body !== note?.text;
  const said = saying(reply?.status === "read" ? (reply.draft.status === "read" ? null : SAYS[reply.draft.status]) : reply?.status === "failed" ? reply.message : reply?.status === "stopped" ? "Stopped." : asking ? "Reading your notes…" : null, tidied, kind);

  return (
    <div className="-mt-3 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {note && tidied ? (
          <Segmented
            size="sm"
            aria-label="Which notes to keep"
            value={tidied.showing}
            onValueChange={(showing) => onChange({ ...tidied, showing, other: body }, tidied.other)}
            options={[
              { value: "tidied", label: "Tidied" },
              { value: "typed", label: "As typed" },
            ]}
          />
        ) : null}
        {rewritten || refused ? null : (
          <Button size="sm" variant={tidied ? "ghost" : "secondary"} loading={asking} onClick={() => void read()}>
            <Sparkles aria-hidden className="size-3.5" />
            {tidied ? "Tidy again" : "Tidy with Spector"}
          </Button>
        )}
        {asking ? (
          <Button size="sm" variant="ghost" onClick={stop}>
            Stop
          </Button>
        ) : null}
      </div>
      <p role="status" className="text-xs text-ink-2 empty:hidden">
        {said}
      </p>
      {!asked && !tidied ? <p className="text-xs text-muted">Writes your notes out, and finds tasks and changes to save with the {kind}.</p> : null}
      {tidied ? (
        <>
          {tidied.showing === "tidied" ? <Differences draft={tidied.draft} body={body} /> : null}
          {stale ? (
            <p className="text-xs text-chip-warn-ink">
              You&apos;ve changed this {kind} since Spector read its notes. {rewritten ? "To have it read again, go back to As typed." : "Tidy again to bring this up to date."}
            </p>
          ) : null}
          <Parts tidied={tidied} onChange={onChange} members={members} viewerId={viewerId} timeZone={timeZone} error={error} />
        </>
      ) : null}
    </div>
  );
}

/** What there is to say under the notes: what's happening now, or what was found. */
function saying(now: string | null, tidied: Tidied | null, kind: Kind): string | null {
  if (now || !tidied) return now;
  const { note, tasks, changes } = tidied.draft;
  const found = [...(tasks.length ? [count(tasks.length, "task")] : []), ...(changes.length ? [count(changes.length, "change")] : [])];
  return [
    note ? "The notes showing here are the ones saved." : "Spector couldn't write these notes out, so they're as you typed them.",
    !found.length ? "Spector found no tasks in them, and nothing to change on file." : tidied.tasks.length + tidied.changes.length ? `Spector found ${list(found)}. What's ticked is saved with the ${kind}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Where the tidied notes and what was typed part ways, until the person puts it right in the box. */
function Differences({ draft: { note, unmentioned }, body }: { draft: Read; body: string }) {
  if (!note) return null;
  const unsure = note.unsure.filter((w) => body.includes(w));
  const lost = note.lost.filter((w) => !body.includes(w));
  const leftOut = note.leftOut.filter((w) => !body.includes(w));
  const untold = unmentioned.filter((name) => !body.toLowerCase().includes(`@${name.toLowerCase()}`));
  return (
    <div className="flex flex-col gap-1 text-xs text-chip-warn-ink empty:hidden">
      {unsure.length ? <p>Not in what you typed: {unsure.join(", ")}</p> : null}
      {lost.length ? <p>In what you typed, and not here: {lost.join(", ")}</p> : null}
      {leftOut.length ? <p>Left out: {leftOut.map((w) => `“${w}”`).join(", ")}</p> : null}
      {untold.length ? (
        <p>
          {list(untold)} {untold.length === 1 ? "is" : "are"} mentioned in what you typed, and not here, so they won&apos;t be told.
        </p>
      ) : null}
    </div>
  );
}

function Parts({ tidied, onChange, members, viewerId, timeZone, error }: { tidied: Tidied; onChange: (tidied: Tidied) => void; members: { id: string; name: string }[]; viewerId: string; timeZone: string; error: PartError | null }) {
  const heading = useId();
  const { tasks, changes, draft } = tidied;
  if (!tasks.length && !changes.length) return null;
  const task = (at: number, to: Partial<TaskPart>) => onChange({ ...tidied, tasks: tasks.map((t, i) => (i === at ? { ...t, ...to } : t)) });
  const change = (at: number, to: Partial<ChangePart>) => onChange({ ...tidied, changes: changes.map((c, i) => (i === at ? { ...c, ...to } : c)) });
  const today = zonedParts(new Date(), timeZone).date;
  const people = members.map((m) => ({ value: m.id, label: m.id === viewerId ? `${m.name} (you)` : m.name }));
  const problem = (kind: PartError["kind"], at: number) => (error?.kind === kind && error.at === at ? error.message : null);
  return (
    <section aria-labelledby={heading} className="rounded-md border border-line-strong bg-paper shadow-button">
      <header className="flex items-center gap-2 pt-2 pr-2 pl-3">
        <SpectorMark size={16} />
        <h3 id={heading} className="min-w-0 flex-1 text-sm font-semibold text-ink">
          From your notes
        </h3>
        <IconButton label="Save none of these" size="sm" onClick={() => onChange({ ...tidied, tasks: [], changes: [] })}>
          <X />
        </IconButton>
      </header>
      <div className="flex flex-col gap-4 px-3 pt-1 pb-3">
        {tasks.length ? (
          <fieldset className="min-w-0">
            <legend className="mb-2 text-xs font-semibold text-ink-2">Tasks</legend>
            <ul className="flex flex-col gap-3.5">
              {tasks.map((t, i) => (
                <TaskRow key={i} n={i + 1} part={t} people={people} today={today} error={problem("task", i)} onChange={(to) => task(i, to)} />
              ))}
            </ul>
            {draft.full ? <p className="mt-2 text-xs text-muted">That&apos;s as many tasks as Spector lists at once, so there may be more.</p> : null}
          </fieldset>
        ) : null}
        {changes.length ? (
          <fieldset className="min-w-0">
            <legend className="mb-2 text-xs font-semibold text-ink-2">Changes on file</legend>
            <ul className="flex flex-col gap-3.5">
              {changes.map((c, i) => (
                <ChangeRow key={c.change.key} n={i + 1} part={c} error={problem("change", i)} onChange={(to) => change(i, to)} />
              ))}
            </ul>
          </fieldset>
        ) : null}
      </div>
    </section>
  );
}

const Problem = ({ id, children }: { id: string; children: string | null }) =>
  children ? (
    <p id={id} role="alert" className="text-xs text-danger">
      {children}
    </p>
  ) : null;

function TaskRow({ n, part: { on, title, owner, day, item }, people, today, error, onChange }: { n: number; part: TaskPart; people: { value: string; label: string }[]; today: string; error: string | null; onChange: (to: Partial<TaskPart>) => void }) {
  const problem = useId();
  return (
    <li data-part={`task-${n - 1}`} className="flex items-start gap-2.5">
      <Checkbox checked={on} onCheckedChange={(v) => onChange({ on: v === true })} aria-label={`Save task ${n}`} className="mt-2" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {/* As many lines as it takes: what's saved can be read whole. It's one line of text all the same. */}
        <Textarea
          aria-label={`Task ${n}`}
          rows={Math.max(1, Math.ceil(title.length / 42))}
          value={title}
          onChange={(e) => onChange({ title: e.target.value.replace(/\s*\n\s*/g, " ") })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) e.preventDefault();
          }}
          maxLength={300}
          disabled={!on}
          invalid={Boolean(error)}
          aria-describedby={error ? problem : undefined}
          className="min-h-0! resize-none! field-sizing-content"
        />
        {on ? (
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem]">
            <Select aria-label={`Owner of task ${n}`} value={owner} onValueChange={(v) => onChange({ owner: v })} options={people} />
            <Input type="date" aria-label={`Due date of task ${n}`} min={today} value={day} onChange={(e) => onChange({ day: e.target.value })} />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs break-words text-muted">
          {item.whose === "client" ? <Badge tone="blue">Client&apos;s promise</Badge> : null}
          <span className="min-w-0">“{item.words}”</span>
        </div>
        {on && item.due && !day ? <p className="text-xs text-ink-2">No due date: the notes say “{item.due.words}”.</p> : null}
        {item.unsure.length ? <p className="text-xs text-chip-warn-ink">Not in what you typed: {item.unsure.join(", ")}</p> : null}
        <Problem id={problem}>{error}</Problem>
      </div>
    </li>
  );
}

/** A value whole, as the record shows it. */
function shown({ type, options }: LogChange, value: PropertyValue): string {
  if (type === "number" || type === "money") return amountText(type === "money", value);
  if (type === "date") return dateOnly(String(value));
  return options?.find((o) => o.value === value)?.label ?? String(value);
}

function ChangeRow({ n, part: { on, pick, change }, error, onChange }: { n: number; part: ChangePart; error: string | null; onChange: (to: Partial<ChangePart>) => void }) {
  const id = useId();
  const values = valuesOf(change);
  return (
    <li data-part={`change-${n - 1}`} className="flex items-start gap-2.5 text-sm">
      <Checkbox id={id} checked={on} onCheckedChange={(v) => onChange({ on: v === true })} aria-describedby={`${id}-to${error ? ` ${id}-error` : ""}`} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label htmlFor={id} className="break-words">
          <span className="font-medium text-ink">{change.label}</span> <span className="text-muted">for {change.of}</span>
        </label>
        <div id={`${id}-to`} className="break-words text-ink">
          {isEmpty(change.was) ? (
            <span className="text-muted">Empty now</span>
          ) : (
            <span className="text-muted">
              Now <span className="line-through decoration-line-strong">{shown(change, change.was)}</span>
            </span>
          )}
          {values.length === 1 ? (
            <>
              <span aria-hidden className="mx-1.5 text-muted">
                →
              </span>
              <span className="sr-only">, becomes </span>
              {shown(change, change.value)}
            </>
          ) : null}
        </div>
        {values.length === 1 ? (
          <p className="text-xs break-words text-muted">“{change.words}”</p>
        ) : (
          <>
            <p className="text-xs text-ink-2">The notes give more than one. Choose which to save.</p>
            <Radios
              aria-label={`${change.label} for ${change.of}`}
              value={on ? String(pick) : ""}
              onValueChange={(v) => onChange({ on: true, pick: Number(v) })}
              options={values.map((v, i) => ({ value: String(i), label: `${shown(change, v.value)}${sameValue(change.type, v.value, change.was) ? " (on file now)" : ""}`, hint: `“${v.words}”` }))}
            />
          </>
        )}
        <Problem id={`${id}-error`}>{error}</Problem>
      </div>
    </li>
  );
}
