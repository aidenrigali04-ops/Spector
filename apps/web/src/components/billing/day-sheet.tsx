"use client";

import { addDays, dayKey, formatHours, parseDuration, type DayMatter, type DayThing, type DayTime, type DayWordsKept, type DayWordsLess, type DayWritten } from "@spector/core";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Sparkles, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { readDayTime, recordDayTime } from "@/app/(paper)/(app)/invoices/time/day-actions";
import { formatDay } from "@/lib/billing";
import { useAsking } from "../ai/asking";
import { useShell } from "../shell/shell-context";
import { Button, FOCUS_RING, Input, Sheet, Textarea } from "../ui";

/*
 * Time from the person's own day (M5, Slice 6c): what they did on each matter, with the hours and the words to record it
 * by. What has hours is recorded, all of it at once; what doesn't is left. Nothing is saved before that, and what was
 * typed stays while the page is open, another day's too. On a matter, one press has Spector write the words the person
 * hasn't: never the hours, and never over what they typed.
 */

interface Typed {
  hours: string;
  words: string;
}
const first = (t: DayThing): Typed => ({ hours: t.minutes === null ? "" : formatHours(t.minutes), words: t.words });
const count = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;
const OFFLINE = "You're offline. Try again when you're back.";

export function DaySheet({ me, day: startsOn, week, writes = false }: { me: string; /** The day it opens on. */ day: string; /** The days on the page behind it. */ week: readonly string[]; /** Spector can write the words (`invoices-time`). */ writes?: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(startsOn);
  const [time, setTime] = useState<DayTime | null>(null);
  const [typed, setTyped] = useState<Record<string, Partial<Typed>>>({});
  /** What came of asking Spector for each thing's words. */
  const [written, setWritten] = useState<Record<string, DayWritten>>({});
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();
  /** The day asked for last: an answer for another one is late. */
  const asked = useRef("");
  const list = useRef<HTMLDivElement>(null);

  const read = (on: string) => {
    asked.current = on;
    setDay(on);
    setTime(null);
    setWrong({});
    setError(null);
    startReading(async () => {
      const r = await readDayTime(on).catch(() => ({ ok: false as const, message: OFFLINE }));
      if (asked.current !== on) return;
      if (r.ok) setTime(r.time);
      else setError(r.message);
    });
  };

  const keyOf = (t: DayThing) => `${day} ${dayKey(t)}`;
  const of = (t: DayThing): Typed => ({ ...first(t), ...(written[keyOf(t)]?.words ? { words: written[keyOf(t)]!.words! } : {}), ...typed[keyOf(t)] });
  const type = (t: DayThing, over: Partial<Typed>) => {
    setTyped((all) => ({ ...all, [keyOf(t)]: { ...all[keyOf(t)], ...over } }));
    setWrong((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== keyOf(t))));
  };
  /** What Spector says of a thing, until the person writes its words themselves. */
  const saidOf = (t: DayThing) => (typed[keyOf(t)]?.words === undefined ? written[keyOf(t)] : undefined);
  const isTheirs = (t: DayThing) => Boolean(typed[keyOf(t)]?.words?.trim());
  const put = (answer: readonly DayWritten[]) => {
    const its = Object.fromEntries(answer.map((w) => [`${day} ${w.key}`, w]));
    setWritten((all) => ({ ...all, ...its }));
    // A field they had emptied takes what was written. One they've typed in keeps it.
    setTyped((all) => Object.fromEntries(Object.entries(all).map(([key, { words, ...rest }]) => [key, words === undefined || (its[key]?.words && !words.trim()) ? rest : { ...rest, words }])));
  };
  const takeBack = (of: readonly DayThing[]) => {
    const gone = new Set(of.map(keyOf));
    setWritten((all) => Object.fromEntries(Object.entries(all).filter(([key]) => !gone.has(key))));
  };
  const things = time?.things ?? [];
  const chosen = things.filter((t) => of(t).hours.trim() !== "");
  const minutes = chosen.reduce((sum, t) => sum + (parseDuration(of(t).hours) ?? 0), 0);

  const record = () => {
    if (!time || saving) return;
    const bad: Record<string, string> = {};
    for (const t of chosen) {
      if (parseDuration(of(t).hours) === null) bad[keyOf(t)] = "Enter the time as 1.5, 1h30m or 90m (up to a day).";
      else if (!of(t).words.trim()) bad[keyOf(t)] = "Say what you did.";
    }
    setWrong(bad);
    setError(null);
    const at = chosen.find((t) => bad[keyOf(t)]);
    if (at) {
      const field = parseDuration(of(at).hours) === null ? "input" : "textarea";
      return list.current?.querySelector<HTMLElement>(`[data-thing="${dayKey(at)}"] ${field}`)?.focus();
    }
    startSaving(async () => {
      const entries = chosen.map((t) => ({ kind: t.kind, id: t.id, matterId: t.matterId, minutes: parseDuration(of(t).hours)!, words: of(t).words.trim() }));
      const logged = Object.fromEntries(time.matters.map((m) => [m.id, m.logged]));
      const r = await recordDayTime({ me, day, logged, entries }).catch(() => ({ ok: false as const, message: "We couldn't tell whether it was recorded. Close this and look at your time before you try again." }));
      if (!r.ok) {
        if ("time" in r && r.time) setTime(r.time);
        return setError(r.message);
      }
      notify(`Recorded ${count(entries.length)}, ${formatHours(minutes)} h`);
      setOpen(false);
      if (week.includes(day)) router.refresh();
      else router.push(`/invoices/time?week=${day}`);
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(to) => {
        if (saving) return;
        setOpen(to);
        if (to) read(startsOn);
      }}
      // Its trigger, so the keyboard comes back to it when the sheet closes.
      trigger={
        <Button size="sm">
          <Sun aria-hidden className="size-4" />
          From your day
        </Button>
      }
      width={640}
      title="Time from your day"
      description="What you did on your matters. Only what has hours is recorded."
      footer={
        <>
          {/* The button says what it will record; a change to it is read out here. */}
          <span role="status" className="sr-only">
            {time && chosen.length ? `${count(chosen.length)} with hours, ${formatHours(minutes)} in all` : ""}
          </span>
          <Button onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={record} loading={saving} disabled={chosen.length === 0}>
            {chosen.length ? `Record ${count(chosen.length)}, ${formatHours(minutes)} h` : "Record"}
          </Button>
        </>
      }
    >
      <div ref={list} className="flex flex-col gap-5">
        <div className="flex items-center gap-1">
          <DayButton label="The day before" disabled={saving} onClick={() => read(addDays(day, -1))}>
            <ChevronLeft aria-hidden className="size-4" />
          </DayButton>
          <h3 aria-live="polite" className="min-w-36 text-center text-sm font-semibold text-ink tabular-nums">
            {weekday(day)}, {formatDay(day)}
          </h3>
          <DayButton label="The day after" disabled={saving || !time || day >= time.today} onClick={() => read(addDays(day, 1))}>
            <ChevronRight aria-hidden className="size-4" />
          </DayButton>
        </div>
        {error ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
            {time ? null : (
              <Button size="sm" onClick={() => read(day)} loading={reading}>
                Try again
              </Button>
            )}
          </div>
        ) : null}
        {!time && !error ? (
          <p role="status" className="text-sm text-muted">
            Reading your day.
          </p>
        ) : null}
        {time && things.length === 0 ? <p className="text-sm text-ink-2">Nothing left to log for this day. Meetings, events, calls, documents, agreements and finished tasks on your matters show here.</p> : null}
        {time?.matters.map((m) => (
          <MatterThings key={m.id} matter={m} things={things.filter((t) => t.matterId === m.id)} time={time} of={of} type={type} wrong={(t) => wrong[keyOf(t)]} saidOf={saidOf} disabled={saving}>
            {writes ? <WriteWords me={me} day={time.day} matter={m} things={things.filter((t) => t.matterId === m.id)} isTheirs={isTheirs} saidOf={saidOf} onWritten={put} onUndo={takeBack} disabled={saving} /> : null}
          </MatterThings>
        ))}
      </div>
    </Sheet>
  );
}

const weekday = (day: string) => new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

function DayButton({ label, children, ...rest }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} className={clsx("rounded-md p-1.5 text-icon hover:bg-surface hover:text-ink disabled:pointer-events-none disabled:opacity-40", FOCUS_RING)} {...rest}>
      {children}
    </button>
  );
}

function MatterThings({
  matter,
  things,
  time,
  of,
  type,
  wrong,
  saidOf,
  disabled,
  children,
}: {
  matter: DayMatter;
  things: readonly DayThing[];
  time: DayTime;
  of: (t: DayThing) => Typed;
  type: (t: DayThing, over: Partial<Typed>) => void;
  wrong: (t: DayThing) => string | undefined;
  saidOf: (t: DayThing) => DayWritten | undefined;
  disabled: boolean;
  /** Under the matter's name. */
  children?: React.ReactNode;
}) {
  return (
    <section aria-label={matter.label}>
      <div className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
        <h4 className="min-w-0 text-sm font-semibold break-words text-ink">
          {matter.label} <span className="font-normal text-muted">{matter.clientName}</span>
        </h4>
        {matter.logged ? <span className="shrink-0 text-xs text-ink-2 tabular-nums">{formatHours(matter.logged)} h logged already</span> : null}
      </div>
      {children}
      <ul className="divide-y divide-line">
        {things.map((t) => {
          const name = t.title || t.what;
          const problem = wrong(t);
          const problemId = `${t.kind}-${t.id}-problem`;
          const about = saidOf(t);
          const note = about ? noteOf(about) : "";
          const noteId = `${t.kind}-${t.id}-note`;
          const said = { "aria-invalid": problem ? true : undefined, "aria-describedby": problem ? problemId : undefined };
          return (
            <li key={dayKey(t)} data-thing={dayKey(t)} className="flex flex-col gap-1.5 py-3">
              <p className="text-xs text-muted">
                {t.what}
                {when(t, time.timeZone)}
                {t.title ? (
                  <>
                    {" · "}
                    <a href={t.href} target="_blank" rel="noreferrer" className="text-ink-2 underline underline-offset-2 hover:text-ink">
                      {t.title}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </>
                ) : null}
                {t.sameTime ? <span className="text-ink-2"> · at the same time as {sameTime(t, time)}</span> : null}
              </p>
              <div className="flex items-start gap-2">
                <div className="w-20 shrink-0">
                  <Input value={of(t).hours} onChange={(e) => type(t, { hours: e.target.value })} disabled={disabled} inputMode="decimal" autoComplete="off" placeholder="Hours" aria-label={`Hours for ${name}`} className="text-right tabular-nums" {...said} />
                </div>
                <div className="min-w-0 flex-1">
                  <Textarea value={of(t).words} onChange={(e) => type(t, { words: e.target.value })} disabled={disabled} rows={2} maxLength={2_000} placeholder="What you did, as the client will read it" aria-label={`What you did for ${name}`} {...said} aria-describedby={[problem ? problemId : "", note ? noteId : ""].filter(Boolean).join(" ") || undefined} />
                  {note ? (
                    <p id={noteId} className="mt-1 text-xs text-muted">
                      {note}
                    </p>
                  ) : null}
                </div>
              </div>
              {problem ? (
                <p id={problemId} role="alert" className="text-xs text-danger">
                  {problem}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const KEPT: Record<DayWordsKept, string> = {
  private: "Not read: it's private.",
  thin: "Spector had nothing to add.",
  dropped: "What Spector wrote didn't hold up, so this stays as it was.",
  left: "Not written yet.",
};
const LESS: Record<DayWordsLess, string> = {
  cut: "It was too long to read whole.",
  refused: "The meeting's notes weren't read: someone in it said no to AI.",
};
const noteOf = ({ words, kept, less }: DayWritten): string => [words ? "Written by Spector." : kept ? KEPT[kept] : "", less ? LESS[less] : ""].filter(Boolean).join(" ");

function outcome(answer: readonly DayWritten[]): string {
  const wrote = answer.filter((w) => w.words).length;
  const kept = answer.length - wrote;
  if (!wrote) return "Spector wrote nothing new here.";
  return `Spector wrote ${wrote === 1 ? "1 description" : `${wrote} descriptions`}${kept ? ` and left ${kept} as ${kept === 1 ? "it was" : "they were"}` : ""}. Check ${wrote === 1 ? "it" : "them"} before you record.`;
}

/** Has Spector write the words of one matter's things that the person hasn't, and takes them back. */
function WriteWords({
  me,
  day,
  matter,
  things,
  isTheirs,
  saidOf,
  onWritten,
  onUndo,
  disabled,
}: {
  me: string;
  day: string;
  matter: DayMatter;
  things: readonly DayThing[];
  isTheirs: (t: DayThing) => boolean;
  saidOf: (t: DayThing) => DayWritten | undefined;
  onWritten: (answer: readonly DayWritten[]) => void;
  onUndo: (things: readonly DayThing[]) => void;
  disabled: boolean;
}) {
  const { asked, now, send, stop, dismiss } = useAsking<object, { written: DayWritten[] }>(`${me}:${day}:${matter.id}:words`, (got) => (Array.isArray(got.written) ? { written: got.written as DayWritten[] } : null));
  const reply = asked?.reply;
  const asking = reply?.status === "asking";
  const row = useRef<HTMLDivElement>(null);
  // Another day, or the sheet closed: nobody is waiting for it any more.
  const leave = useEffectEvent(dismiss);
  useEffect(() => () => leave(), []);

  const left = things.filter((t) => !isTheirs(t) && (!saidOf(t) || saidOf(t)!.kept === "left"));
  const wrote = things.some((t) => saidOf(t)?.words);
  const ask = async () => {
    await send({}, "/api/billing/time/words", { day, matterId: matter.id, things: left.map(dayKey) });
    const got = now()?.reply;
    if (got?.status !== "read") return;
    onWritten(got.written);
    // The button that was pressed may be gone: the keyboard goes on from here, unless it's somewhere else by now.
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!at || at === document.body || at.getAttribute("role") === "dialog") row.current?.focus();
    });
  };
  const said = asking ? "Writing the descriptions." : reply?.status === "stopped" ? "Stopped." : reply?.status === "failed" ? reply.message : reply?.status === "read" ? outcome(reply.written) : "";
  const again = left.length > 0 && !(reply?.status === "failed" && reply.final);
  if (!again && !asking && !wrote && !said) return null;
  return (
    <div ref={row} tabIndex={-1} role="group" aria-label={`Descriptions for ${matter.label}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-2 focus:outline-none">
      {again || asking ? (
        <Button size="sm" variant="secondary" loading={asking} disabled={disabled} onClick={() => void ask()}>
          <Sparkles aria-hidden className="size-3.5" />
          {reply?.status === "failed" ? "Try again" : left.length < things.filter((t) => !isTheirs(t)).length ? "Write the rest" : "Write descriptions"}
        </Button>
      ) : null}
      {asking ? (
        <Button size="sm" variant="ghost" onClick={stop}>
          Stop
        </Button>
      ) : null}
      <p role="status" className="min-w-0 text-sm text-ink-2 empty:hidden">
        {said}
      </p>
      {wrote && !asking ? (
        <Button
          size="sm"
          variant="ghost"
          className="-ml-2.5"
          disabled={disabled}
          onClick={() => {
            onUndo(things);
            dismiss();
            row.current?.focus();
          }}
        >
          Undo
        </Button>
      ) : null}
    </div>
  );
}

/** When it was, and a length that isn't in the hours: a call's own figure, beside a meeting it may be. */
function when(t: DayThing, timeZone: string): string {
  if (!t.from) return "";
  const at = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const length = t.kind === "activity" && t.length ? `, ${t.length} min` : "";
  if (!t.to) return `, ${at.format(new Date(t.from))}${length}`;
  const between = at.formatRange(new Date(t.from), new Date(t.to));
  return t.kind === "document" ? `, saved ${between}` : `, ${between}`;
}

function sameTime(t: DayThing, time: DayTime): string {
  const { title, matterId } = t.sameTime!;
  const other = matterId === t.matterId ? null : time.matters.find((m) => m.id === matterId);
  return other ? `${title} (${other.label})` : title;
}
