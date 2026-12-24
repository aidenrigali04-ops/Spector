"use client";

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Flag, Gavel, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Dialog, Field, IconButton, Input, Segmented, Select, Textarea } from "@/components/ui";
import { ME, memberName, TEAM } from "./data/people";
import { addDays, clock, dayNumber, monthName, shortDate, weekday, weekdayDate, weekdayName, weekStart } from "./dates";
import { blankEvent, eventAsked, type EventDraft } from "./event-asked";
import { matterName, newId, update, useDemo } from "./store";
import type { CalEvent } from "./types";
import { ModulePage, TRY, textLink, useDemoShell } from "./ui";

const HOUR = 48;
const LOOK: Record<CalEvent["kind"], { box: string; Icon: typeof Users }> = {
  Meeting: { box: "bg-[color-mix(in_srgb,var(--color-cal-blue)_13%,var(--paper))] border-l-cal-blue", Icon: Users },
  Consultation: { box: "bg-[color-mix(in_srgb,var(--color-cal-violet)_13%,var(--paper))] border-l-cal-violet", Icon: Users },
  Hearing: { box: "bg-[color-mix(in_srgb,var(--color-cal-teal)_13%,var(--paper))] border-l-cal-teal", Icon: Gavel },
  Deadline: { box: "bg-[color-mix(in_srgb,var(--color-cal-red)_12%,var(--paper))] border-l-cal-red", Icon: Flag },
};

/** Side-by-side lanes for events that overlap. */
function lanes(events: CalEvent[]): { e: CalEvent; lane: number; of: number }[] {
  const timed = events.filter((e) => e.start !== null).sort((a, b) => a.start! - b.start! || b.end! - a.end!);
  const out: { e: CalEvent; lane: number; of: number }[] = [];
  let group: typeof out = [];
  let end = -1;
  for (const e of timed) {
    if (e.start! >= end) {
      group = [];
      end = -1;
    }
    const taken = new Set(group.filter((g) => g.e.end! > e.start!).map((g) => g.lane));
    let lane = 0;
    while (taken.has(lane)) lane += 1;
    const item = { e, lane, of: 1 };
    group.push(item);
    out.push(item);
    const of = Math.max(...group.map((g) => g.lane)) + 1;
    for (const g of group) g.of = of;
    end = Math.max(end, e.end!);
  }
  return out;
}

export function CalendarHome() {
  const d = useDemo();
  const { own } = useDemoShell();
  const router = useRouter();
  // One asked for in the chat opens here, filled in.
  const params = useSearchParams();
  const asked = params.get("new") === "1" ? eventAsked(params, d.today, Intl.DateTimeFormat().resolvedOptions().timeZone) : null;
  const [day, setDay] = useState(d.today);
  const [view, setView] = useState<"week" | "month" | "list">(() => (matchMedia("(max-width: 639px)").matches ? "list" : "week")); // drawn in the browser only: a week doesn't fit a phone
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const done = (at?: string) => {
    if (at) setDay(at);
    setDraft(null);
    if (asked) router.replace(`${TRY}/calendar`);
  };
  const start = weekStart(day);
  const step = (n: number) => setDay(view === "month" ? addDays(`${day.slice(0, 8)}15`, n * 30) : addDays(day, n * 7));
  const event = d.events.find((e) => e.id === openId);
  const label = view === "month" ? monthName(day) : view === "list" ? "Next six weeks" : `${shortDate(start)} to ${shortDate(addDays(start, 6))}`;
  return (
    <ModulePage
      product="calendar"
      title="Calendar"
      actions={
        <>
          <Segmented aria-label="View" value={view} onValueChange={setView} options={[{ value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "list", label: "List" }]} />
          <Button onClick={() => own("calendar")}>Use your own dates</Button>
          <Button variant="primary" onClick={() => setDraft(blankEvent(d.today, 600))}><Plus aria-hidden /> Create event</Button>
        </>
      }
    >
      <div className="flex items-center gap-1 border-b border-line px-4 pb-3 md:px-6">
        {view !== "list" ? (
          <>
            <Button onClick={() => setDay(d.today)}>Today</Button>
            <IconButton label="Earlier" onClick={() => step(-1)}><ChevronLeft /></IconButton>
            <IconButton label="Later" onClick={() => step(1)}><ChevronRight /></IconButton>
          </>
        ) : null}
        <h2 aria-live="polite" className="ml-1 text-md font-medium">{label}</h2>
      </div>
      {view === "week" ? <Week start={start} onOpen={setOpenId} onNew={(x, s) => setDraft(blankEvent(x, s))} /> : null}
      {view === "month" ? <Month day={day} onOpen={setOpenId} onDay={(x) => (setDay(x), setView("week"))} /> : null}
      {view === "list" ? <Agenda onOpen={setOpenId} /> : null}
      {event ? <EventCard event={event} onClose={() => setOpenId(null)} /> : null}
      {asked ? <NewEvent key={params.toString()} draft={asked} onDone={done} /> : draft ? <NewEvent draft={draft} onDone={done} /> : null}
    </ModulePage>
  );
}

function Chip({ e, onOpen }: { e: CalEvent; onOpen: (id: string) => void }) {
  const { box, Icon } = LOOK[e.kind];
  return (
    <button type="button" onClick={() => onOpen(e.id)} title={e.title} className={clsx("flex h-6 w-full items-center gap-1 overflow-hidden rounded-sm border-l-3 px-1.5 text-left text-xs font-medium text-ink focus-visible:outline-2 focus-visible:outline-cta", box, e.done && "line-through opacity-60")}>
      <Icon aria-hidden className="size-3 shrink-0" /> <span className="truncate">{e.title}</span>
    </button>
  );
}

function Week({ start, onOpen, onNew }: { start: string; onOpen: (id: string) => void; onNew: (day: string, start: number) => void }) {
  const d = useDemo();
  const box = useRef<HTMLDivElement>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  useEffect(() => {
    if (box.current) box.current.scrollTop = 8 * HOUR;
  }, []);
  const on = (x: string) => d.events.filter((e) => e.day === x);
  return (
    <div ref={box} tabIndex={0} role="group" aria-label="Week" className="scroll-quiet h-[calc(100dvh-170px)] min-h-96 overflow-auto">
      <div className="min-w-[820px]">
        <div className="sticky top-0 z-[var(--z-sticky)] grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-line bg-paper">
          <span />
          {days.map((x) => (
            <div key={x} className="min-w-0 border-l border-line px-1 pt-2 pb-1">
              <p className={clsx("text-center text-xs", x === d.today ? "font-medium text-cta-ink" : "text-muted")}>{weekdayName(x)}</p>
              <p className="mt-0.5 flex justify-center"><span className={clsx("grid size-7 place-items-center rounded-full text-md font-medium", x === d.today && "bg-cta text-cta-fg")}>{dayNumber(x)}</span></p>
              <div className="mt-1 flex min-h-6 flex-col gap-0.5">{on(x).filter((e) => e.start === null).map((e) => <Chip key={e.id} e={e} onOpen={onOpen} />)}</div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
          <div aria-hidden>{Array.from({ length: 24 }, (_, h) => <p key={h} style={{ height: HOUR }} className="relative pr-2 text-right text-2xs text-muted"><span className="absolute -top-2 right-2">{h ? clock(h * 60) : ""}</span></p>)}</div>
          {days.map((x) => (
            <div
              key={x}
              className={clsx("relative border-l border-line", [0, 6].includes(weekday(x)) && "bg-surface/60")}
              style={{ height: HOUR * 24, backgroundImage: "linear-gradient(to bottom, var(--line) 1px, transparent 1px)", backgroundSize: `100% ${HOUR}px` }}
              onDoubleClick={(e) => {
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                onNew(x, Math.floor((y / HOUR) * 2) * 30);
              }}
            >
              {lanes(on(x)).map(({ e, lane, of }) => {
                const { box: look, Icon } = LOOK[e.kind];
                // Only what fits whole: a title alone, then its time, then a second line of title.
                const long = e.end! - e.start!;
                const tall = long >= 45;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onOpen(e.id)}
                    onDoubleClick={(ev) => ev.stopPropagation()}
                    style={{ top: (e.start! / 60) * HOUR + 1, height: ((e.end! - e.start!) / 60) * HOUR - 2, left: `calc(${(lane / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 6px)` }}
                    className={clsx("absolute overflow-hidden rounded-md border-l-3 px-1.5 text-left text-xs text-ink hover:z-[1] hover:shadow-raise focus-visible:z-[1] focus-visible:outline-2 focus-visible:outline-cta", tall ? "py-0.5" : "", look)}
                  >
                    <span className={clsx("flex gap-1 font-medium", tall ? "items-start" : "items-center")}><Icon aria-hidden className="mt-0.5 size-3 shrink-0" /><span className={long >= 90 ? "line-clamp-2" : "truncate"}>{e.title}</span></span>
                    {tall ? <span className="block truncate leading-4 text-ink-2">{clock(e.start!)}</span> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Month({ day, onOpen, onDay }: { day: string; onOpen: (id: string) => void; onDay: (day: string) => void }) {
  const d = useDemo();
  const first = weekStart(`${day.slice(0, 8)}01`);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  return (
    <div className="scroll-quiet overflow-x-auto">
      <div className="grid min-w-[720px] grid-cols-7">
        {days.slice(0, 7).map((x) => <p key={x} className="border-b border-line py-1.5 text-center text-xs text-muted">{weekdayName(x)}</p>)}
        {days.map((x) => {
          const list = d.events.filter((e) => e.day === x).sort((a, b) => (a.start ?? -1) - (b.start ?? -1));
          return (
            <div key={x} className="flex min-h-28 min-w-0 flex-col gap-0.5 border-b border-l border-line p-1">
              <button type="button" aria-label={weekdayDate(x)} onClick={() => onDay(x)} className={clsx("mx-auto grid size-7 place-items-center rounded-full text-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-cta", x === d.today ? "bg-cta font-medium text-cta-fg hover:bg-cta-hover" : x.slice(0, 7) === day.slice(0, 7) ? "text-ink" : "text-muted")}>{dayNumber(x)}</button>
              {list.slice(0, 3).map((e) => <Chip key={e.id} e={e} onOpen={onOpen} />)}
              {list.length > 3 ? <button type="button" onClick={() => onDay(x)} className="rounded-sm px-1.5 text-left text-xs text-muted hover:text-ink">{list.length - 3} more</button> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Agenda({ onOpen }: { onOpen: (id: string) => void }) {
  const d = useDemo();
  const list = d.events.filter((e) => e.day >= d.today && e.day <= addDays(d.today, 42)).sort((a, b) => a.day.localeCompare(b.day) || (a.start ?? -1) - (b.start ?? -1));
  return (
    <div className="flex max-w-[860px] flex-col gap-6 px-4 py-5 md:px-6">
      {[...new Set(list.map((e) => e.day))].map((x) => (
        <section key={x} aria-label={weekdayDate(x)} className="grid gap-2 sm:grid-cols-[180px_1fr]">
          <h3 className={clsx("pt-2 font-medium", x === d.today && "text-cta-ink")}>{x === d.today ? "Today" : weekdayDate(x)}</h3>
          <ul>
            {list.filter((e) => e.day === x).map((e) => {
              const { Icon } = LOOK[e.kind];
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => onOpen(e.id)} className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 text-left hover:bg-surface focus-visible:outline-2 focus-visible:outline-cta">
                    <Icon aria-hidden className={clsx("size-4", e.kind === "Deadline" ? "text-danger-mark" : "text-icon")} />
                    <span className="w-20 shrink-0 text-muted">{e.start === null ? "All day" : clock(e.start)}</span>
                    <span className={clsx("min-w-0 flex-1 font-medium", e.done && "text-muted line-through")}>{e.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function EventCard({ event: e, onClose }: { event: CalEvent; onClose: () => void }) {
  const d = useDemo();
  const { notify } = useDemoShell();
  const drop = () => {
    update((x) => ({ ...x, events: x.events.filter((y) => y.id !== e.id) }));
    onClose();
    notify("Event deleted", { undo: { run: async () => (update((x) => ({ ...x, events: [...x.events, e] })), true), done: "Event restored" } });
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={e.title}
      description={`${weekdayDate(e.day)}${e.start === null ? "" : `, ${clock(e.start)} to ${clock(e.end!)}`}`}
      footer={
        <>
          <Button variant="danger" className="mr-auto" onClick={drop}>Delete</Button>
          {e.kind === "Deadline" ? <Button variant="primary" onClick={() => (update((x) => ({ ...x, events: x.events.map((y) => (y.id === e.id ? { ...y, done: !y.done } : y)) })), onClose())}>{e.done ? "Mark not done" : "Mark done"}</Button> : <Button onClick={onClose}>Close</Button>}
        </>
      }
    >
      <dl className="flex flex-col gap-3">
        <div><dt className="text-muted">Kind</dt><dd>{e.kind}</dd></div>
        {e.who.length > 0 ? <div><dt className="text-muted">With</dt><dd>{e.who.map((id) => (id === ME ? "You" : memberName(id))).join(", ")}</dd></div> : null}
        {e.where ? <div><dt className="text-muted">Where</dt><dd>{e.where}</dd></div> : null}
        {e.matter ? <div><dt className="text-muted">Matter</dt><dd><Link href={`${TRY}/matters/${e.matter}`} className={clsx(textLink, "text-cta-ink")}>{matterName(d, e.matter)}</Link></dd></div> : null}
        {e.notes ? <div><dt className="text-muted">Notes</dt><dd>{e.notes}</dd></div> : null}
      </dl>
    </Dialog>
  );
}

const COLLEAGUES = TEAM.filter((m) => m.id !== ME);
const ALL_DAY = "all";
const lengthOf = (n: number) => (n < 60 ? `${n} minutes` : `${Math.floor(n / 60)} ${n < 120 ? "hour" : "hours"}${n % 60 ? ` ${n % 60} minutes` : ""}`);
/** The usual choices, with the one asked for among them. */
const withAsked = (usual: number[], asked: number) => [...new Set([...usual, asked])].sort((a, b) => a - b);

function NewEvent({ draft, onDone }: { draft: EventDraft; /** With the day it was put on, when there is a new one. */ onDone: (day?: string) => void }) {
  const d = useDemo();
  const { notify } = useDemoShell();
  const [title, setTitle] = useState(draft.title);
  const [kind, setKind] = useState(draft.kind);
  const [day, setDay] = useState(draft.day);
  const [start, setStart] = useState(draft.start === null ? ALL_DAY : String(draft.start));
  const [length, setLength] = useState(String(draft.minutes));
  const [guests, setGuests] = useState(draft.guests);
  const [matter, setMatter] = useState(draft.matter ?? "none");
  const [where, setWhere] = useState(draft.where);
  const [notes, setNotes] = useState("");
  const ok = title.trim() !== "" && /^\d{4}-\d\d-\d\d$/.test(day);
  const timed = kind !== "Deadline";
  const create = () => {
    if (!ok) return;
    const s = timed && start !== ALL_DAY ? Number(start) : null;
    const e: CalEvent = {
      id: newId("ev"), title: title.trim(), kind, day, start: s, end: s === null ? null : Math.min(1440, s + Number(length)), matter: matter === "none" ? null : matter, where: where.trim(), notes: notes.trim(),
      who: timed ? [ME, ...guests] : [],
    };
    update((x) => ({ ...x, events: [...x.events, e] }));
    notify(`Added to ${weekdayDate(day)}`);
    onDone(day);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onDone()} title="Create event" footer={<><Button onClick={() => onDone()}>Cancel</Button><Button variant="primary" disabled={!ok} onClick={create}>Create event</Button></>}>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-4">
        <Field label="Title" className="col-span-2">{({ id }) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Kind">{({ id }) => <Select id={id} value={kind} onValueChange={(v) => setKind(v as CalEvent["kind"])} options={(["Meeting", "Hearing", "Consultation", "Deadline"] as const).map((v) => ({ value: v, label: v }))} />}</Field>
        <Field label="Day">{({ id }) => <Input id={id} type="date" value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
        {timed ? (
          <>
            <Field label="Starts">{({ id }) => <Select id={id} value={start} onValueChange={setStart} options={[{ value: ALL_DAY, label: "All day" }, ...withAsked(Array.from({ length: 48 }, (_, i) => i * 30), draft.start ?? 0).map((m) => ({ value: String(m), label: clock(m) }))]} />}</Field>
            {start === ALL_DAY ? null : <Field label="Length">{({ id }) => <Select id={id} value={length} onValueChange={setLength} options={withAsked([30, 60, 90, 120], draft.minutes).map((m) => ({ value: String(m), label: lengthOf(m) }))} />}</Field>}
            <fieldset className="col-span-2">
              <legend className="text-sm font-medium">With</legend>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                {COLLEAGUES.map((m) => (
                  <label key={m.id} className="flex min-h-6 items-center gap-2 text-sm">
                    <Checkbox checked={guests.includes(m.id)} onCheckedChange={(on) => setGuests((g) => (on === true ? [...g, m.id] : g.filter((id) => id !== m.id)))} />
                    {m.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label="Where" optional className="col-span-2">{({ id }) => <Input id={id} value={where} onChange={(e) => setWhere(e.target.value)} />}</Field>
          </>
        ) : null}
        <Field label="Matter" className="col-span-2">{({ id }) => <Select id={id} value={matter} onValueChange={setMatter} options={[{ value: "none", label: "No matter" }, ...d.matters.map((m) => ({ value: m.id, label: m.name }))]} />}</Field>
        <Field label="Notes" optional className="col-span-2">{({ id }) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}
