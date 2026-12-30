"use client";

import { addDays, clockLabel, exactTime, hoursAndMinutes, PREPARE_EVENTS, REVIEW_LABEL, shortDay, timeRange, wallMinutes, zonedParts, type CalendarView, type Clock, type EventAhead, type MyMeeting, type MyWeek, type MyWeekRead, type ToPrepare, type WeekPrep, type WeekPrepAnswer } from "@spector/core";
import { Square } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { OFFLINE_COPY, useAsking, type Reply } from "@/components/ai/asking";
import { NotRead } from "@/components/ai/record-links";
import { RecordPoint } from "@/components/ai/record-point";
import { Dropped } from "@/components/ai/spector-frame";
import { Button, FOCUS_RING, Sheet, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { cardHref } from "./occurrence";
import { useCalendarPrefs } from "./prefs";

/*
 * My week (Calendar's AI, part 6), from the calendar's header: the signed-in person's own deadlines, the times they're
 * booked twice, days with little room left and open tasks, for the week on screen. Code works those out, so they're there
 * as it opens. What needs preparing is Spector's to say, and only when they press for it.
 */

/** The most tasks listed here: the rest are a press away, in My tasks. */
const TASKS_SHOWN = 8;
const MY_TASKS = "/clients/tasks";

const RANGE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** One of a series is its own. */
const keyOf = (e: { id: string; at?: string | null }) => `${e.id}@${e.at ?? ""}`;
const noon = (day: string) => new Date(`${day}T12:00:00Z`);
/** When it is, under the day it's listed on: its hours, or both its days when it has more than one. */
function whenOf(e: MyMeeting, timeZone: string, clock: Clock): string {
  if (e.allDay) {
    const last = addDays(e.endDate!, -1);
    return last === e.startDate ? "All day" : `All day, ${shortDay(e.startDate!)} to ${shortDay(last)}`;
  }
  const [start, end] = [new Date(e.startsAt!), new Date(e.endsAt!)];
  const dayOf = (at: Date) => zonedParts(at, timeZone).date;
  // One that ends at midnight ends on its own day.
  if (dayOf(start) === dayOf(new Date(end.getTime() - 1))) return timeRange(e.startsAt!, e.endsAt!, timeZone, clock);
  const said = (at: Date) => `${shortDay(dayOf(at))}, ${clockLabel(wallMinutes(at, timeZone), clock)}`;
  return `${said(start)} to ${said(end)}`;
}
const LINK = cn("rounded-sm text-left font-medium text-ink underline-offset-2 hover:underline [overflow-wrap:anywhere]", FOCUS_RING);

type Read = { status: "reading" } | { status: "failed"; message: string } | { status: "read"; read: MyWeekRead };

/** The week that has `date` in it, read as the panel opens, and again whenever the calendar's own events are (`stamp`). */
function useMyWeek(date: string, stamp: unknown): { read: Read; again: () => void } {
  const [read, setRead] = useState<Read>({ status: "reading" });
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      // What's there stays when it couldn't be read again, but never under another week's name.
      const failed = (message: string) => setRead((was) => (was.status === "read" && was.read.week.days.includes(date) ? was : { status: "failed", message }));
      try {
        const response = await fetch(`/api/calendar/week?date=${date}`, { signal: controller.signal });
        const got = (await response.json().catch(() => null)) as (MyWeekRead & { error?: string }) | null;
        if (controller.signal.aborted) return;
        if (response.ok && got?.week) setRead({ status: "read", read: got });
        else failed(got?.error ?? OFFLINE_COPY);
      } catch {
        if (!controller.signal.aborted) failed("Your week couldn't be read. Check your connection and try again.");
      }
    })();
    return () => controller.abort();
  }, [date, stamp, asked]);
  return {
    read: read.status === "read" && !read.read.week.days.includes(date) ? { status: "reading" } : read,
    again: () => {
      setRead({ status: "reading" });
      setAsked((n) => n + 1);
    },
  };
}

interface Ways {
  /** The view the calendar opens on: an event's link lands there, with its card open. */
  home: CalendarView;
  /** An event's or a day's link was pressed: the panel gives way to the calendar. */
  onFollow: (event: { id: string; at: string | null } | null) => void;
}

export function MyWeekPanel({ date, stamp, viewerId, onClose, ...ways }: Ways & { date: string; stamp: unknown; viewerId: string; onClose: () => void }) {
  const { read, again } = useMyWeek(date, stamp);
  const days = read.status === "read" ? read.read.week.days : null;
  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())} title="My week" description={days ? <span className="tabular-nums">{RANGE.formatRange(noon(days[0]!), noon(days.at(-1)!))}</span> : undefined} width={480}>
      <div className="flex flex-col gap-6 text-sm leading-[1.55] text-ink" aria-busy={read.status === "reading"}>
        {read.status === "reading" ? (
          <Reading />
        ) : read.status === "failed" ? (
          <div className="flex flex-col items-start gap-3">
            <p role="alert" className="text-ink-2">
              {read.message}
            </p>
            <Button size="sm" onClick={again}>
              Try again
            </Button>
          </div>
        ) : (
          <Week {...read.read} viewerId={viewerId} date={date} {...ways} />
        )}
      </div>
    </Sheet>
  );
}

const Reading = () => (
  <div className="flex flex-col gap-3">
    <span className="sr-only">Reading your week…</span>
    <Skeleton className="h-4 w-28" />
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-full" />
  </div>
);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** What's said under a name, with a dot between. */
const Beside = ({ parts, late = false, warn = null }: { parts: (string | null | undefined | false)[]; late?: boolean; /** What to know before it's relied on. */ warn?: string | null }) => (
  <p className="text-ink-2 tabular-nums [overflow-wrap:anywhere]">
    {late ? <span className="font-medium text-danger">Overdue · </span> : null}
    {warn ? <span className="font-medium text-chip-warn-ink">{warn} · </span> : null}
    {parts.filter(Boolean).join(" · ")}
  </p>
);

function Week({ week, ahead, viewerId, date, home, onFollow }: MyWeekRead & Ways & { viewerId: string; date: string }) {
  const { clock } = useCalendarPrefs();
  const { deadlines, clashes, full, tasks, timeZone } = week;
  const open = (e: { id: string; at: string | null; title: string }, day: string) => (
    <Link href={cardHref({ id: e.id, seriesId: e.at ? e.id : null, occurrence: e.at }, day, { home })} scroll={false} onClick={() => onFollow(e)} className={LINK}>
      {e.title}
    </Link>
  );
  const where = (x: Pick<MyWeek["deadlines"][number], "matter" | "client">) => x.matter?.name ?? x.client?.name;
  return (
    <>
      {deadlines.length || clashes.length || full.length || tasks.length ? null : <p className="text-ink-2">No deadlines, double bookings, full days or tasks of yours this week.</p>}
      {deadlines.length ? (
        <Section title="Deadlines">
          <ul className="flex flex-col gap-2.5">
            {deadlines.map((d) => (
              <li key={keyOf(d)}>
                {open(d, d.day)}
                <Beside late={d.overdue} warn={d.unverified && REVIEW_LABEL[d.unverified]} parts={[shortDay(d.day), where(d), d.backup && "You're the backup"]} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {clashes.length ? (
        <Section title="Booked twice">
          <ul className="flex flex-col gap-3">
            {clashes.map((c) => (
              <li key={`${c.day} ${c.events.map(keyOf).join()}`} className="flex flex-col gap-1">
                <p className="text-ink-2">{c.to === c.day ? shortDay(c.day) : `${shortDay(c.day)} to ${shortDay(c.to)}`}</p>
                <ul className="flex flex-col gap-1.5 border-l-2 border-line pl-3">
                  {c.events.map((e) => (
                    <li key={keyOf(e)}>
                      {open(e, c.day)}
                      <Beside parts={[whenOf(e, timeZone, clock), e.unanswered && "Not answered yet"]} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {full.length ? (
        <Section title="Little room left">
          <ul className="flex flex-col gap-1.5">
            {full.map((f) => (
              <li key={f.day}>
                <Link href={`/calendar?view=day&date=${f.day}`} scroll={false} onClick={() => onFollow(null)} className={LINK}>
                  {shortDay(f.day)}
                </Link>
                <Beside parts={[`${hoursAndMinutes(f.booked)} of your ${hoursAndMinutes(f.open)} is booked`]} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {ahead?.length ? <Preparing ahead={ahead} viewerId={viewerId} date={date} week={week} open={open} /> : null}
      {tasks.length ? (
        <Section title="Tasks">
          <ul className="flex flex-col gap-2.5">
            {tasks.slice(0, TASKS_SHOWN).map((t) => (
              <li key={t.id}>
                <p className="font-medium [overflow-wrap:anywhere]">{t.title}</p>
                <Beside late={t.overdue} parts={[exactTime(new Date(t.dueAt), timeZone), where(t)]} />
              </li>
            ))}
          </ul>
          <Link href={MY_TASKS} className={cn("w-fit rounded-sm text-cta-ink underline-offset-2 hover:underline", FOCUS_RING)}>
            {tasks.length > TASKS_SHOWN ? `${tasks.length - TASKS_SHOWN} more in My tasks` : "Open My tasks"}
          </Link>
        </Section>
      ) : null}
      {week.cut ? <p className="text-xs text-muted">There was more than could be read at once, so something may be missing here.</p> : null}
    </>
  );
}

const SAYS: Record<Exclude<WeekPrep["status"], "answered">, string> = {
  nothing: "Nothing on file is still open before these events.",
  unread: "Spector didn't read for any of these events.",
  unbacked: "Spector found something, but couldn't show where it comes from, so it isn't shown.",
  refused: "Spector couldn't look through this week.",
};

function Preparing({ ahead, viewerId, date, week, open }: { ahead: EventAhead[]; viewerId: string; date: string; week: MyWeek; open: (e: EventAhead, day: string) => React.ReactNode }) {
  // Held for these events as they are: one that's added, moved or renamed since has nothing said of it yet.
  const key = `${viewerId}:my-week:${week.days[0]}:${JSON.stringify(ahead)}`;
  const { asked, send, stop } = useAsking<{ at: string }, WeekPrepAnswer>(key, (body) => (body.prep ? (body as unknown as WeekPrepAnswer) : null));
  const reply = asked?.reply ?? null;
  const ask = () => void send({ at: new Date().toISOString() }, "/api/calendar/week", { date });
  const asking = reply?.status === "asking";
  // Nobody is waiting for it once the panel is closed, or once it's of other events. What was read stays for the next time it opens.
  useEffect(() => stop, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Math.min(ahead.length, PREPARE_EVENTS);
  return (
    <Section title="What needs preparing">
      <div aria-live="polite" aria-busy={asking} className="flex flex-col gap-3">
        {!reply ? (
          <p className="text-ink-2">{`Spector reads what's on file for ${n === 1 ? "the next event" : `${n} of the events`} you have ahead and says what's still open before ${n === 1 ? "it" : "each"}.`}</p>
        ) : asking ? (
          <p className="text-muted">Reading what&apos;s on file…</p>
        ) : (
          <Prepared reply={reply as Exclude<typeof reply, { status: "asking" }>} at={exactTime(new Date(asked!.at), week.timeZone)} open={open} />
        )}
      </div>
      {asking ? (
        <Button size="sm" className="w-fit" onClick={stop}>
          <Square aria-hidden className="size-3 fill-current" />
          Stop
        </Button>
      ) : reply?.status === "failed" && reply.final ? null : (
        <Button size="sm" className="w-fit" onClick={ask}>
          {reply ? (reply.status === "read" ? "Look again" : "Try again") : "Find what's still open"}
        </Button>
      )}
    </Section>
  );
}

function Prepared({ reply, at, open }: { reply: Exclude<Reply<WeekPrepAnswer>, { status: "asking" }>; at: string; open: (e: EventAhead, day: string) => React.ReactNode }) {
  if (reply.status !== "read") return <p className="text-ink-2">{reply.status === "failed" ? reply.message : "Stopped."}</p>;
  const { prep, notRead } = reply;
  return (
    <>
      {prep.status === "answered" ? (
        <ul className="flex flex-col gap-4">
          {byEvent(prep.items).map(({ event, items }) => (
            <li key={keyOf(event)} className="flex flex-col gap-1.5">
              <div>
                {open(event, event.day)}
                <Beside parts={[shortDay(event.day)]} />
              </div>
              <ul className="flex flex-col gap-2 border-l-2 border-line pl-3">
                {items.map((item, i) => (
                  <RecordPoint key={i} point={item} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-2">{prep.status === "nothing" && notRead.length ? "Spector found nothing still open in what it read." : SAYS[prep.status]}</p>
      )}
      <div className="flex flex-col gap-1">
        {prep.status === "answered" ? <Dropped count={prep.dropped} full={prep.full} /> : null}
        <NotRead notRead={notRead} />
        <p className="text-xs text-muted">{`Written ${at}. Only you can see this, and it isn't saved.`}</p>
      </div>
    </>
  );
}

/** What's said, under the event it's for. They come in the week's order. */
function byEvent(items: readonly ToPrepare[]): { event: EventAhead; items: ToPrepare[] }[] {
  const out: { event: EventAhead; items: ToPrepare[] }[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (last && last.event.id === item.event.id && last.event.at === item.event.at) last.items.push(item);
    else out.push({ event: item.event, items: [item] });
  }
  return out;
}
