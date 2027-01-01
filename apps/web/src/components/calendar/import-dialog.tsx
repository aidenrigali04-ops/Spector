"use client";

import { ICS_MAX_LENGTH, parseIcs } from "@spector/core";
import { FileUp } from "lucide-react";
import { useId, useRef, useState } from "react";
import { acceptImportedMoves, importEvents, type ImportResult } from "@/app/(paper)/(app)/calendar/actions";
import { Button, Callout, Checkbox, Dialog, Field, Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Named } from "@/server/calendar/week";
import { dayLabel } from "./event-form";

/*
 * Import events (M2, Slice 5d), from your own calendar's menu, as Google Calendar's Import takes a file another
 * calendar exported: choose the file (or drop it), see what's in it and what won't come, choose where it goes, and
 * import. The browser reads the file for the preview; the server reads it again to import.
 */

const MINE = "mine";
/** The notes a preview lists before "and N more". */
const SHOWN_NOTES = 4;
/** The changed dates listed before "and N more". */
const SHOWN_DIFFERENT = 100;

type Read = { name: string; text: string; events: number; repeating: number; notes: string[] };

export function ImportDialog({
  open,
  onOpenChange,
  matters,
  timeZone,
  onImported,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The matters in the person's calendar list: an import can go on one of them. */
  matters: Named[];
  /** The person's zone, for times the file gives without one. */
  timeZone: string;
  onImported: (result: Extract<ImportResult, { ok: true }>) => void;
  /** Dates the file had otherwise were taken from it: what to say. */
  onMoved: (said: string) => void;
}) {
  const formId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<Read | null>(null);
  const [target, setTarget] = useState(MINE);
  const [error, setError] = useState<{ field?: "file" | "matterId"; message: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  /** What came of it, while there's something to look at: events the file has at another time than the calendar. */
  const [done, setDone] = useState<Extract<ImportResult, { ok: true }> | null>(null);

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (f.size > ICS_MAX_LENGTH) {
      setFile(null);
      setError({ field: "file", message: "The file is too large to read. Export a shorter range and try again." });
      return;
    }
    const text = await f.text();
    const read = parseIcs(text, timeZone);
    if (read.events.length === 0) {
      setFile(null);
      setError({ field: "file", message: read.notes[0] ?? "There are no events in this file." });
      return;
    }
    const top = read.events.filter((e) => !e.recurrenceId);
    setFile({ name: f.name, text, events: top.length, repeating: top.filter((e) => e.recurrence).length, notes: read.notes });
  };

  const save = async () => {
    if (saving || !file) return;
    setSaving(true);
    const result = await importEvents({ text: file.text, matterId: target === MINE ? null : target }).catch(
      (): ImportResult => ({ ok: false, message: "Couldn't import the file. Try again." }),
    );
    setSaving(false);
    if (!result.ok) {
      setError({ field: result.field, message: result.message });
      return;
    }
    if (result.differs.length) setDone(result);
    onImported(result);
  };

  const count = file ? `${file.events.toLocaleString("en-US")} ${file.events === 1 ? "event" : "events"}` : null;

  if (done) return <ImportedDates open={open} onOpenChange={onOpenChange} result={done} onMoved={onMoved} />;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Import events"
      description="From a calendar file (.ics) another calendar exported. Guests aren't invited, and nobody is told."
      width={480}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={!file || saving}>
            {count ? `Import ${count}` : "Import"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="File" error={error && error.field !== "matterId" ? error.message : undefined}>
          {({ id, describedBy }) => (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void choose(e.dataTransfer.files[0]);
              }}
              className={cn(
                "flex flex-col items-center gap-2 rounded-md border border-dashed border-line-strong px-6 py-5 text-center",
                dragging && "border-cta bg-cta-soft/50",
              )}
            >
              <FileUp aria-hidden className="size-5 text-muted" />
              {file ? (
                <p className="text-sm text-ink">
                  <span className="font-medium">{file.name}</span>
                  <span className="block text-ink-2" data-testid="import-summary">
                    {count}
                    {file.repeating ? `, ${file.repeating} of them repeating` : ""}
                  </span>
                </p>
              ) : (
                <p className="text-sm text-ink-2">Drop a .ics file here.</p>
              )}
              <Button size="sm" aria-describedby={describedBy} onClick={() => input.current?.click()}>
                {file ? "Choose another file" : "Choose a file"}
              </Button>
              <input
                id={id}
                ref={input}
                type="file"
                accept=".ics,text/calendar"
                className="sr-only"
                tabIndex={-1}
                aria-label="Choose a calendar file"
                onChange={(e) => {
                  void choose(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          )}
        </Field>
        {file && file.notes.length ? (
          <div className="grid gap-1 text-sm" role="note" aria-label="Not imported">
            <p className="font-medium text-ink">Not everything will come:</p>
            <ul className="list-disc pl-5 text-ink-2">
              {file.notes.slice(0, SHOWN_NOTES).map((n) => (
                <li key={n}>{n}</li>
              ))}
              {file.notes.length > SHOWN_NOTES ? <li>And {file.notes.length - SHOWN_NOTES} more.</li> : null}
            </ul>
          </div>
        ) : null}
        <Field label="Add to" hint={matters.length ? "A matter's events are on its calendar, for everyone who can open the matter." : undefined} error={error?.field === "matterId" ? error.message : undefined}>
          {({ id, describedBy, invalid }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              value={target}
              onValueChange={setTarget}
              options={[{ value: MINE, label: "My calendar" }, ...matters.map((m) => ({ value: m.id, label: m.name }))]}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/** What the toast says after an import. */
export function importedText(r: { imported: number; already: number }): string {
  const events = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "event" : "events"}`;
  if (r.imported && r.already) return `Imported ${events(r.imported)}. ${r.already.toLocaleString("en-US")} ${r.already === 1 ? "was" : "were"} already there.`;
  if (r.imported) return `Imported ${events(r.imported)}`;
  if (r.already) return `Nothing new: ${r.already === 1 ? "the event was" : `all ${r.already.toLocaleString("en-US")} events were`} already there.`;
  return "Nothing was imported.";
}

/**
 * Saves a calendar as a file (Slice 5d). Fetched rather than followed, so a refusal is said in a toast rather than
 * saved as a file; null when it's saved, else what to say.
 */
export async function downloadCalendar(id: string): Promise<string | null> {
  const res = await fetch(`/api/calendar/export?calendar=${encodeURIComponent(id)}`).catch(() => null);
  if (!res?.ok) return "Couldn't export the calendar. Try again.";
  const header = res.headers.get("content-disposition") ?? "";
  const utf = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  const name = utf ? decodeURIComponent(utf) : (/filename="([^"]+)"/.exec(header)?.[1] ?? "calendar.ics");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return null;
}

/** "2 events" and, with any, "and 1 deadline". */
function movedCount(events: number, deadlines: number): string {
  const n = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
  return deadlines ? `${n(events, "event")} and ${n(deadlines, "deadline")}` : n(events, "event");
}

/**
 * After an import: events already on the calendar that the file has at another time, the old one beside the new one.
 * Nothing moves until the person ticks it. A deadline on the matter that counts from the old day is listed under its
 * event, and goes along only when it's ticked too.
 */
function ImportedDates({
  open,
  onOpenChange,
  result,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: Extract<ImportResult, { ok: true }>;
  onMoved: (said: string) => void;
}) {
  const listId = useId();
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  /** Each deadline that goes along, and under which event: two events can have been on the day it counts from. */
  const [along, setAlong] = useState<ReadonlyMap<string, number>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = result.differs.slice(0, SHOWN_DIFFERENT);
  const more = result.differs.length - shown.length;
  const movable = shown.some((d) => d.move);
  const going = [...along].filter(([, i]) => ticked.has(i));

  const tick = (i: number, on: boolean) =>
    setTicked((all) => {
      const next = new Set(all);
      if (on) next.add(i);
      else next.delete(i);
      return next;
    });
  const take = (id: string, i: number, on: boolean) =>
    setAlong((all) => {
      const next = new Map(all);
      if (on) next.set(id, i);
      else next.delete(id);
      return next;
    });
  const save = async () => {
    if (saving || ticked.size === 0) return;
    setSaving(true);
    setError(null);
    const r = await acceptImportedMoves(
      shown.flatMap((d, i) => (d.move && ticked.has(i) ? [{ ...d.move, deadlines: going.filter(([, under]) => under === i).map(([id]) => id) }] : [])),
    ).catch(() => ({ ok: false as const, message: "Couldn't move them. Try again." }));
    setSaving(false);
    if (!r.ok) return setError(r.message);
    onMoved(`Moved ${movedCount(r.events, r.deadlines)}`);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (saving ? undefined : onOpenChange(next))}
      title={result.differs.length === 1 ? "The file has another date for one event" : `The file has other dates for ${result.differs.length.toLocaleString("en-US")} events`}
      description={`${result.imported ? `${importedText({ imported: result.imported, already: 0 })}. ` : ""}${movable ? "Nothing on your calendar has moved. Tick the ones to move." : "Nothing on your calendar has moved."}`}
      width={560}
      footer={
        movable ? (
          <>
            <Button variant="ghost" disabled={saving} onClick={() => onOpenChange(false)}>
              Leave as they are
            </Button>
            <Button variant="primary" disabled={saving || ticked.size === 0} loading={saving} onClick={() => void save()}>
              {ticked.size === 0 ? "Move" : `Move ${movedCount(ticked.size, going.length)}`}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        )
      }
    >
      <div className="grid gap-3">
        <ul aria-label="Dates the file has otherwise" className="divide-y divide-line rounded-md border border-line">
          {shown.map((d, i) => {
            const boxId = `${listId}-${i}`;
            return (
              <li key={i} className="grid gap-2 px-3 py-2.5 text-sm">
                <div className="flex items-start gap-3">
                  {d.move ? <Checkbox id={boxId} className="mt-0.5" checked={ticked.has(i)} disabled={saving} onCheckedChange={(on) => tick(i, on === true)} /> : null}
                  <label htmlFor={d.move ? boxId : undefined} className="min-w-0 flex-1">
                    <span className="block font-medium text-ink [overflow-wrap:anywhere]">{d.title}</span>
                    <span className="mt-1 grid gap-x-4 gap-y-1 text-ink-2 tabular-nums sm:grid-cols-2">
                      <span>
                        <span className="block text-muted">On your calendar</span> {d.here}
                      </span>
                      <span>
                        <span className="block text-muted">In the file</span> {d.file ?? "Taken off"}
                      </span>
                    </span>
                    {d.move ? null : <span className="mt-1 block text-muted">Change this one on the calendar.</span>}
                  </label>
                </div>
                {d.deadlines.length ? (
                  <ul aria-label={`Deadlines counted from the old date of ${d.title}`} className="ml-7 grid gap-2 border-l border-line pl-3">
                    {d.deadlines.map((m) => {
                      const id = `${boxId}-${m.id}`;
                      return (
                        <li key={m.id} className="flex items-start gap-3">
                          <Checkbox
                            id={id}
                            className="mt-0.5"
                            checked={ticked.has(i) && along.get(m.id) === i}
                            disabled={saving || !m.canMove || !ticked.has(i)}
                            onCheckedChange={(on) => take(m.id, i, on === true)}
                          />
                          <label htmlFor={id} className="min-w-0 flex-1 text-ink-2">
                            <span className="block text-ink [overflow-wrap:anywhere]">Deadline: {m.title}</span>
                            <span className="block tabular-nums">
                              {dayLabel(m.from, true)} to {dayLabel(m.to, true)}
                              {m.rolled ? <span className="text-muted">. Moved off the weekend</span> : null}
                            </span>
                            <span className="block text-muted">Counts from {m.trigger}, on the same day</span>
                            {m.canMove ? null : <span className="block text-muted">Ask {m.who ?? "its responsible attorney"} to move it</span>}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
          {more > 0 ? <li className="px-3 py-2.5 text-sm text-ink-2">And {more.toLocaleString("en-US")} more. Import the file again after these to see them.</li> : null}
        </ul>
        {error ? <Callout tone="danger">{error}</Callout> : null}
      </div>
    </Dialog>
  );
}
