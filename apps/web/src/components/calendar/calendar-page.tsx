"use client";

import {
  addDays,
  calendarHref,
  longDay,
  MAX_GUESTS,
  ownDays,
  printHref,
  shiftView,
  timedAt,
  VIEW,
  viewDays,
  viewLabel,
  viewsFor,
  type CalendarColor,
  type CalendarId,
  type CalendarView as View,
  type GuestResponse,
} from "@spector/core";
import { ChevronLeft, ChevronRight, EyeOff, ListChecks, PanelLeft, Search, Settings, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, use, useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import {
  addMatterCalendar,
  deleteEvent,
  confirmDeadline,
  markDeadlineDone,
  respond,
  moveEvent,
  removeMatterCalendar,
  restoreEvent,
  setCalendarColor,
  setCalendarShown,
  showOnly,
  undoEventChange,
  type CalendarResult,
  type ConfirmResult,
  type EventResult,
  type EventUndo,
  type Scope,
} from "@/app/(paper)/(app)/calendar/actions";
import { setTaskDone } from "@/app/(paper)/(app)/clients/task-actions";
import { openMeetingForEvent } from "@/app/(paper)/(app)/meetings/actions";
import { ProductLogo } from "@/components/brand/logos";
import { useShell } from "@/components/shell/shell-context";
import { Button, IconButton, Sheet, Skeleton, Spinner } from "@/components/ui";
import { scrollWithin } from "@/lib/scroll-within";
import { usePersistentState } from "@/lib/use-persistent-state";
import type { BusyBlock, CalendarEntry, CalendarWeek, Named, WeekEvent, WeekTask } from "@/server/calendar/week";
import { CalendarList, type ListActions, type MeetWithList } from "./calendar-list";
import { CreateButton } from "./create-button";
import { EventCard, type CardTarget } from "./event-card";
import { canChange } from "./kinds";
import { lastView, useLastView } from "./last-view";
import { useCalendarPrefs } from "./prefs";
import { PrepBrief } from "./prep-brief";
import { CalendarSettingsDialog } from "./settings-dialog";
import { MiniMonth } from "./mini-month";
import { MonthGrid } from "./month-grid";
import { MyWeekPanel } from "./my-week";
import { blockAfter, blockOf, duplicateHref, editHref, eventKey, landing } from "./occurrence";
import { QuickCreate, type Draft, type QuickFields } from "./quick-create";
import { scopeWarnings, scopesFor, useRecurringChoice, type ScopeQuestion } from "./recurring-choice";
import { ScheduleView } from "./schedule-view";
import { typeAhead } from "./type-ahead";
import { ViewMenu } from "./view-menu";
import { WeekGrid } from "./week-grid";
import { WorkingHoursDialog } from "./working-hours";
import { downloadCalendar, ImportDialog, importedText } from "./import-dialog";
import { useLiveCalendar } from "./live";
import { YearView } from "./year-view";

/*
 * Calendar, modeled on Google Calendar. The frame (the range, the mini month, the view's days) draws at once from
 * the address; the events stream in. Moving on, or to another view, changes the heading and the days at once and
 * fills the events when they arrive; the address keeps the view and the date, so Back and a shared link work.
 * "Week" in the names below is whichever days the view shows.
 */

type Patch = { id: CalendarId; shown?: boolean; color?: CalendarColor } | { only: CalendarId };
/**
 * An event change on its way: drawn at once, and gone again if the save fails. Each names its block by key (an
 * occurrence's id is its series'); a change to a series (`series`, from `from` on) changes each of its occurrences.
 */
type EventPatch =
  | { id: string; gone: true; series?: { id: string; from?: string } }
  | { id: string; startsAt: string; endsAt: string }
  | { id: string; done: { at: string; by: { id: string; name: string } } | null }
  /** The viewer's answer, and their note when it changed (null clears it). */
  | { id: string; response: GuestResponse; note?: string | null; series?: string };

const ANSWERED: Record<GuestResponse, string> = { yes: "Answered Yes", no: "Answered No", maybe: "Answered Maybe", needs_action: "Answer cleared" };

const NO_TICKS: Record<string, boolean> = {};

const SEARCH = "/calendar/search";

const TYPING = "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']";

export function CalendarView({
  view = "week",
  date,
  phone = false,
  today,
  timeZone,
  viewerId,
  now = null,
  openEvent = null,
  openAt = null,
  inWords = false,
  prep = false,
  recap = false,
  week,
}: {
  /** The view the address asks for. */
  view?: View;
  /** The day the address asks for. */
  date: string;
  /** A phone's browser: the calendar opens on Schedule, and the menu has 3 days in place of 4. */
  phone?: boolean;
  /** The firm's today. */
  today: string;
  timeZone: string;
  /** The signed-in person: their own events drag, and their cards offer Edit and Delete. */
  viewerId: string;
  now?: string | null;
  /** An event whose card opens once the week is on screen (`?event=`, as a deadline's reminder links). */
  openEvent?: string | null;
  /** Which occurrence of it, for a repeating event (`?at=`, its original start). */
  openAt?: string | null;
  /** Whether Spector can fill quick create in from a title typed in words. */
  inWords?: boolean;
  /** Whether Spector writes the prep brief of a hearing or a meeting. */
  prep?: boolean;
  /** Whether Meetings drafts a recap from a meeting's notes. */
  recap?: boolean;
  /** Null when the week couldn't be read: the frame stays, with a way to try again. */
  week: Promise<CalendarWeek | null>;
}) {
  const prefs = useCalendarPrefs();
  const { weekStart } = prefs;
  const router = useRouter();
  // Counted, so each opening starts from the settings kept now.
  const [settings, setSettings] = useState<{ n: number; open: boolean }>({ n: 0, open: false });
  const { notify } = useShell();
  const [moving, startMove] = useTransition();
  const [at, setAt] = useOptimistic({ view, date });
  const [, startChange] = useTransition();
  const [patches, addPatch] = useOptimistic<Patch[], Patch>([], (all, p) => [...all, p]);
  // A ticked task shows ticked until the week is read again; then the week says what it is.
  const [ticked, setTicked] = useState<{ week: Promise<CalendarWeek | null>; done: Record<string, boolean> }>({ week, done: {} });
  const taskDone = ticked.week === week ? ticked.done : NO_TICKS;
  const [sheet, setSheet] = useState(false);
  const [myWeek, setMyWeek] = useState(false);
  // Counted, so the event the address already names opens its card again when it's pressed in My week.
  const [reopened, setReopened] = useState(0);
  // Meet with: who's picked, and whether Meet with turned their calendar on (so clearing them turns it off again).
  // Kept for this tab, so the editor and back (its own page) doesn't drop them while their calendars stay on.
  const [storedMeeting, storeMeeting] = usePersistentState(`spector:calendar:meeting:${viewerId}`, "", { session: true });
  const meeting = useMemo(() => meetingFrom(storedMeeting), [storedMeeting]);
  const setMeeting = (next: Meeting[]) => storeMeeting(next.length ? JSON.stringify(next) : "");
  const days = viewDays(at.view, at.date, weekStart);
  const home: View = phone ? "schedule" : "week";
  const [, remember] = useLastView(viewerId);
  useEffect(() => remember(lastView(home, view, date)), [remember, home, view, date]);

  const go = useCallback(
    (to: { view?: View; date?: string }) =>
      startMove(() => {
        const next = { view: to.view ?? at.view, date: to.date ?? at.date };
        setAt(next);
        router.push(calendarHref(next, { today, home }), { scroll: false });
      }),
    [at, home, router, setAt, today],
  );
  const step = useCallback((by: 1 | -1) => go({ date: shiftView(at.view, at.date, by, today) }), [at, go, today]);
  const ways: Ways = {
    onPickDay: (day) => go({ view: "day", date: day }),
    // Today's month lands on today, so W from there shows this week.
    onPickMonth: (first) => go({ view: "month", date: today.startsWith(first.slice(0, 7)) ? today : first }),
    onNext: () => step(1),
  };
  // A new event starts at the next half hour when today is on screen, else on the day shown.
  const { view: shownView, date: shownDate } = at;
  const create = useCallback(
    (kind: "meeting" | "deadline") => {
      const onToday = ownDays(shownView, shownDate, viewDays(shownView, shownDate, weekStart)).includes(today);
      router.push(newEventWith(meeting, kind, onToday ? { today } : { day: shownDate, timeZone }));
    },
    [meeting, router, shownDate, shownView, timeZone, today, weekStart],
  );

  // What's typed before the field is on screen goes into it, not to the calendar's keys.
  const openSearch = useCallback(() => {
    typeAhead();
    router.push(SEARCH);
  }, [router]);

  // A view opened by its key or from the menu takes the keyboard once it's drawn, so the arrows and Tab start there,
  // not on something the last view left behind.
  // The view it's for: a push that Next drops (another key pressed first) leaves no flag for a later change to use.
  const landOnView = useRef<View | null>(null);
  useEffect(() => {
    if (landOnView.current !== view) return;
    landOnView.current = null;
    document.querySelector<HTMLElement>("[data-calendar-view] [data-view-body]")?.focus({ preventScroll: true });
  }, [view]);
  const openView = useCallback(
    (next: View) => {
      if (next === at.view) return;
      landOnView.current = next;
      go({ view: next });
    },
    [at.view, go],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.(TYPING)) return;
      // The shell hears / too, for a chat's composer, and may have heard it first.
      if (e.key === "/") {
        e.preventDefault();
        openSearch();
        return;
      }
      if (e.defaultPrevented) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const other = viewsFor(phone).find((v) => VIEW[v].key === key);
      if (key === "t") go({ date: today });
      else if (key === "j" || key === "ArrowRight") step(1);
      else if (key === "k" || key === "ArrowLeft") step(-1);
      else if (key === "c") create("meeting");
      else if (other) openView(other);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [create, go, openSearch, openView, phone, step, today]);

  const change = (patch: Patch, run: () => Promise<CalendarResult>) =>
    startChange(async () => {
      addPatch(patch);
      const result = await run();
      if (!result.ok) notify(result.message, { tone: "danger" });
    });

  // An event the address names is drawn even when its calendar is hidden. Hiding a calendar stops naming it, so the
  // event goes with the rest of its calendar; one on a calendar still shown stays as it is.
  const unname = () => {
    if (openEvent) router.replace(calendarHref(at, { today, home }), { scroll: false });
  };
  const actions: ListActions = {
    onShown: (id, shown) => {
      if (!shown) unname();
      change({ id, shown }, () => setCalendarShown(id, shown));
    },
    onOnly: (id) => {
      unname();
      change({ only: id }, () => showOnly(id));
    },
    onColor: (id, color) => change({ id, color }, () => setCalendarColor(id, color)),
    onAddMatter: (matterId) => change({ id: `matter:${matterId}`, shown: true }, () => addMatterCalendar(matterId)),
    onRemoveMatter: (matterId) => change({ id: `matter:${matterId}`, shown: false }, () => removeMatterCalendar(matterId)),
  };

  const meetWith: MeetWithList = {
    meeting,
    onPick: (m, shown) => {
      if (meeting.some((x) => x.id === m.id)) return;
      setMeeting([...meeting, { id: m.id, name: m.name, showed: !shown }]);
      if (!shown) actions.onShown(`member:${m.id}`, true);
    },
    onRemove: (m) => {
      const was = meeting.find((x) => x.id === m.id);
      setMeeting(meeting.filter((x) => x.id !== m.id));
      if (was?.showed) actions.onShown(`member:${m.id}`, false);
    },
  };

  const toggleTask = (task: WeekTask, done: boolean) => {
    setTicked((t) => ({ week, done: { ...(t.week === week ? t.done : {}), [task.id]: done } }));
    void setTaskDone(task.id, done).then((result) => {
      if (result.ok) {
        router.refresh();
        return;
      }
      // Back to what the week says.
      setTicked((t) => (t.week === week ? { week, done: Object.fromEntries(Object.entries(t.done).filter(([id]) => id !== task.id)) } : t));
      notify(result.message, { tone: "danger" });
    });
  };

  const frame = { view: at.view, days, date: at.date, today, timeZone, now };
  const side = (
    <div className="grid gap-5">
      <MiniMonth
        date={at.date}
        today={today}
        shown={at.view === "year" ? [] : ownDays(at.view, at.date, days)}
        weekStart={weekStart}
        onPick={(d) => {
          setSheet(false);
          go({ date: d });
        }}
      />
      <Suspense fallback={<ListSkeleton />}>
        <ListFrom week={week} patches={patches} actions={actions} meetWith={meetWith} />
      </Suspense>
      <Link href="/calendar/trash" className="flex h-8 w-fit items-center gap-2 rounded-md px-2 text-sm text-ink-2 transition-colors hover:bg-surface hover:text-ink">
        <Trash2 aria-hidden className="size-4 text-icon" />
        Trash
      </Link>
    </div>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-2 border-b border-line px-4 py-2.5 md:px-6">
        <ProductLogo product="calendar" size={28} />
        <h1 className="mr-2 text-xl font-semibold text-ink max-sm:sr-only">Calendar</h1>
        <Button variant="secondary" size="sm" onClick={() => go({ date: today })} aria-keyshortcuts="t">
          Today
        </Button>
        <div className="flex">
          <IconButton label={`Previous ${VIEW[at.view].step}`} shortcut="K" size="sm" onClick={() => step(-1)}>
            <ChevronLeft />
          </IconButton>
          <IconButton label={`Next ${VIEW[at.view].step}`} shortcut="J" size="sm" onClick={() => step(1)}>
            <ChevronRight />
          </IconButton>
        </div>
        <h2 className="min-w-0 truncate text-base font-medium text-ink max-md:order-last max-md:basis-full md:text-lg" aria-live="polite">
          {viewLabel(at.view, at.date, weekStart)}
        </h2>
        {moving ? <Spinner aria-label="Loading" className="size-4 text-muted" /> : null}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setMyWeek(true)}>
            <ListChecks aria-hidden />
            <span className="max-sm:sr-only">My week</span>
          </Button>
          <IconButton label="Search the calendar" shortcut="/" size="sm" onClick={openSearch}>
            <Search />
          </IconButton>
          <ViewMenu view={at.view} phone={phone} printHref={printHref(at)} onView={openView} />
          <IconButton label="Settings" size="sm" onClick={() => setSettings((x) => ({ n: x.n + 1, open: true }))}>
            <Settings />
          </IconButton>
          <div className="md:hidden">
            <Sheet
              open={sheet}
              onOpenChange={setSheet}
              title="Calendars"
              width={320}
              trigger={
                <IconButton label="Calendars" size="sm">
                  <PanelLeft />
                </IconButton>
              }
            >
              {sheet ? side : null}
            </Sheet>
          </div>
        </div>
      </header>
      {myWeek ? (
        <MyWeekPanel
          date={at.date}
          stamp={week}
          viewerId={viewerId}
          home={home}
          onClose={() => setMyWeek(false)}
          onFollow={(event) => {
            setMyWeek(false);
            if (event && event.id === openEvent && event.at === openAt) setReopened((n) => n + 1);
          }}
        />
      ) : null}
      <CalendarSettingsDialog
        key={settings.n}
        open={settings.open}
        onOpenChange={(open) => setSettings((x) => ({ ...x, open }))}
        prefs={prefs}
        day={today}
        onSaved={() => {
          setSettings((x) => ({ ...x, open: false }));
          notify("Settings saved");
          router.refresh();
        }}
      />
      <div className="flex min-h-0 flex-1">
        <aside className="scroll-quiet hidden w-64 shrink-0 overflow-y-auto border-r border-line px-3 py-3 md:block">
          <div className="mb-4">
            <CreateButton onCreate={create} />
          </div>
          {side}
        </aside>
        <Suspense fallback={<OnScreen {...frame} {...ways} {...EMPTY} />}>
          <GridFrom
            week={week}
            {...frame}
            ways={ways}
            viewerId={viewerId}
            openEvent={openEvent}
            openAt={openAt}
            reopened={reopened}
            inWords={inWords}
            prep={prep}
            recap={recap}
            patches={patches}
            taskDone={taskDone}
            onToggleTask={toggleTask}
            meeting={meeting}
            onShowDeadlines={() => actions.onShown("deadlines", true)}
            onRetry={() => startMove(() => router.refresh())}
          />
        </Suspense>
      </div>
      <div data-create-floating className="absolute right-4 bottom-4 z-30 md:hidden">
        <CreateButton floating onCreate={create} />
      </div>
    </div>
  );
}

/** The view on screen: which one, its days, and the clock it's drawn by. */
interface Frame {
  view: View;
  days: string[];
  /** The day the address names. */
  date: string;
  today: string;
  timeZone: string;
  now: string | null;
}

/** The ways from one view to another. */
interface Ways {
  /** A day's number: opens Day on it. */
  onPickDay: (day: string) => void;
  /** A month's name in the year: opens Month on it, from its 1st. */
  onPickMonth: (first: string) => void;
  /** Schedule's last line: the next 4 weeks. */
  onNext: () => void;
}

/** A view with nothing on it yet: its frame, while its events load or when they can't be read. */
const EMPTY = { items: null, colorOf: () => "blue" as const, taskColor: "slate" as const, onToggleTask: () => {} };

/** The view itself. Day, 3 days, 4 days and Week are one grid, which keeps its place in the day as they switch. */
function OnScreen({ view, date, now, onPickDay, onPickMonth, onNext, ...grid }: Frame & Ways & Omit<Parameters<typeof WeekGrid>[0], "days" | "now">) {
  const { weekStart } = useCalendarPrefs();
  if (view === "month") return <MonthGrid {...grid} date={date} onPickDay={onPickDay} />;
  if (view === "year") return <YearView {...grid} date={date} weekStart={weekStart} onPickDay={onPickDay} onPickMonth={onPickMonth} />;
  if (view === "schedule") return <ScheduleView {...grid} onPickDay={onPickDay} onNext={onNext} />;
  return <WeekGrid {...grid} now={now} onPickDay={onPickDay} />;
}

/** The list with the changes still on their way applied, so a tick or a colour shows at once. */
function applied(calendars: CalendarEntry[], patches: Patch[]): CalendarEntry[] {
  return patches.reduce<CalendarEntry[]>(
    (list, p) =>
      "only" in p
        ? list.map((c) => ({ ...c, shown: c.id === p.only }))
        : list.map((c) => (c.id === p.id ? { ...c, ...(p.shown === undefined ? {} : { shown: p.shown }), ...(p.color ? { color: p.color } : {}) } : c)),
    calendars,
  );
}

function ListFrom({ week, patches, actions, meetWith }: { week: Promise<CalendarWeek | null>; patches: Patch[]; actions: ListActions; meetWith: MeetWithList }) {
  const data = use(week);
  const router = useRouter();
  const { notify } = useShell();
  // Counted, so each opening starts from the hours the week has now.
  const [hours, setHours] = useState<{ n: number; open: boolean }>({ n: 0, open: false });
  // Counted, so each opening starts with no file chosen.
  const [importing, setImporting] = useState<{ n: number; open: boolean }>({ n: 0, open: false });
  if (!data) return null;
  const calendars = applied(data.calendars, patches);
  return (
    <>
      <CalendarList
        calendars={calendars}
        actions={{
          ...actions,
          onWorkingHours: () => setHours((h) => ({ n: h.n + 1, open: true })),
          onImport: () => setImporting((x) => ({ n: x.n + 1, open: true })),
          onExport: (id) =>
            void downloadCalendar(id).then((failed) => {
              if (failed) notify(failed, { tone: "danger" });
            }),
          onOrders: (matterId) => router.push(`/calendar/orders?matter=${matterId}`),
        }}
        meetWith={meetWith}
      />
      <ImportDialog
        key={`import-${importing.n}`}
        open={importing.open}
        onOpenChange={(open) => setImporting((x) => ({ ...x, open }))}
        matters={calendars.filter((c) => c.group === "matters").map((c) => ({ id: c.id.slice(7), name: c.name }))}
        timeZone={data.prefs.timeZone}
        onImported={(result) => {
          setImporting((x) => ({ ...x, open: false }));
          notify(importedText(result));
          router.refresh();
        }}
      />
      <WorkingHoursDialog
        key={`hours-${hours.n}`}
        open={hours.open}
        onOpenChange={(open) => setHours((h) => ({ ...h, open }))}
        hours={data.hours}
        firmZone={data.timeZone}
        day={data.today}
        onSaved={() => {
          setHours((h) => ({ ...h, open: false }));
          notify("Working hours saved");
          router.refresh();
        }}
      />
    </>
  );
}

function GridFrom({
  week,
  ways,
  viewerId,
  openEvent,
  openAt,
  reopened,
  inWords,
  prep,
  recap,
  patches,
  taskDone,
  onToggleTask,
  meeting,
  onShowDeadlines,
  onRetry,
  ...frame
}: Frame & {
  week: Promise<CalendarWeek | null>;
  ways: Ways;
  viewerId: string;
  openEvent: string | null;
  openAt: string | null;
  reopened: number;
  inWords: boolean;
  prep: boolean;
  recap: boolean;
  patches: Patch[];
  taskDone: Record<string, boolean>;
  onToggleTask: (task: WeekTask, done: boolean) => void;
  /** Meet with's colleagues: the next event made on the week starts with them as guests. */
  meeting: Named[];
  onShowDeadlines: () => void;
  onRetry: () => void;
}) {
  const { days, today, timeZone, now } = frame;
  const data = use(week);
  const router = useRouter();
  const { notify } = useShell();
  const [card, setCard] = useState<CardTarget | null>(null);
  // The event whose prep brief is open: the card gives way to it.
  const [preparing, setPreparing] = useState<{ event: WeekEvent; from: HTMLElement | null } | null>(null);
  // The event being made on the grid, and how many have been, so each draft opens a fresh quick create.
  const [draft, setDraft] = useState<{ n: number; draft: Draft } | null>(null);
  const draftBlock = useRef<HTMLDivElement>(null);
  // What was open belongs to the days it was opened on. Other days may hold the same event, so going back would leave
  // its card open there, beside nothing, with its keys still working.
  const place = `${frame.view}:${days[0]}:${days.length}`;
  const [openedAt, setOpenedAt] = useState(place);
  if (openedAt !== place) {
    setOpenedAt(place);
    setCard(null);
    setDraft(null);
    setPreparing(null);
  }
  const [edits, patchEvent] = useOptimistic<EventPatch[], EventPatch>([], (all, p) => [...all, p]);
  const [editing, startEdit] = useTransition();
  const [question, ask] = useRecurringChoice();
  // Colleagues' changes come in by themselves, but not over a draft or a change being saved.
  useLiveCalendar(draft !== null || editing);
  // The event the address names opens its card once, when its block is on the week, on a hidden calendar or not. An
  // occurrence is named by its series and its key, and is found changed on its own too.
  const opened = useRef<string | null>(null);
  const named = openEvent && `${openEvent}@${openAt ?? ""}#${reopened}`;
  // Next keeps this page while search is open, so the same result opened again is asked for again.
  useEffect(() => () => void (opened.current = null), []);
  useEffect(() => {
    if (!openEvent || !named || opened.current === named || !data || !sameDays(data.days, days)) return;
    // Once the grid has drawn, so the card has its block to open beside.
    const timer = window.setTimeout(() => {
      const event = data.events.find((e) => (openAt ? e.occurrence === openAt && (e.id === openEvent || e.seriesId === openEvent) : e.id === openEvent));
      const from = event && blockOf(eventKey(event));
      if (!event || !from) return;
      opened.current = named;
      scrollWithin(from, { block: "nearest" });
      setCard({ type: "event", event, from });
    }, 0);
    return () => window.clearTimeout(timer);
  });
  if (!data) return <Unread {...frame} {...ways} onRetry={onRetry} />;
  const calendars = applied(data.calendars, patches);
  const byId = new Map(calendars.map((c) => [c.id, c]));
  const shown = (id: CalendarId) => byId.get(id)?.shown ?? false;
  // While other days load, they draw empty rather than under the last ones' events.
  const current = sameDays(data.days, days);
  const items = current
    ? {
        events: patched(
          data.events.filter((e) => e.named || shown(e.calendar)),
          edits,
          viewerId,
        ),
        busy: data.busy.filter((b) => shown(b.calendar)),
        tasks: shown("tasks") ? data.tasks.map((t) => (t.id in taskDone ? { ...t, done: taskDone[t.id]! } : t)) : [],
      }
    : null;
  const colorOf = (id: CalendarId) => byId.get(id)?.color ?? "blue";
  const open = onScreen(card, items);
  // The organizer changes an event; a deadline's responsible and backup attorneys change it too.
  const mine = (event: WeekEvent) => canChange(event, viewerId);
  const edit = (event: WeekEvent) => router.push(editHref(event));
  const duplicate = (event: WeekEvent) => router.push(duplicateHref(event));
  /** Undo for a change: the change's own when it says how (one to a series), else the given one, else none. */
  const undoing = (result: EventResult, own: (() => Promise<boolean>) | null, scoped: boolean) => {
    const undo: EventUndo | undefined = result.ok ? result.undo : undefined;
    if (undo) return async () => (await undoEventChange(undo)).ok;
    return scoped ? null : own;
  };
  /** Which events a change to one occurrence of a series is for; {} for an event that doesn't repeat, null on Cancel. */
  const scopeOf = async (event: WeekEvent, title: string, scopes: Scope[], more: Pick<ScopeQuestion, "warn" | "returnTo"> = {}) => {
    if (!event.seriesId || !event.occurrence) return {};
    const scope = await ask({ title, scopes, ...more });
    return scope ? { scope, at: event.occurrence } : null;
  };

  // A move draws at once; if the save fails, the event springs back and the toast says why. A dropped occurrence of a
  // series waits where it was dropped while the question asks which events move; Cancel springs it back.
  const move = (event: WeekEvent, to: { startsAt: string; endsAt: string }) => {
    setCard(null);
    startEdit(async () => {
      patchEvent({ id: eventKey(event), ...to });
      const scoped = await scopeOf(event, "Change repeating event", scopesFor(event), { warn: scopeWarnings(event, { resets: true }) });
      if (!scoped) return;
      // Offline or mid-deploy the action throws: that's a failed move too, and the event springs back.
      const failed = { ok: false as const, message: "Couldn't move the event. Try again." };
      const result: EventResult = await (scoped.scope ? moveEvent(event.id, to, scoped) : moveEvent(event.id, to)).catch(() => failed);
      if (!result.ok) {
        notify(result.message, { tone: "danger" });
        return;
      }
      const was = { startsAt: event.startsAt!, endsAt: event.endsAt! };
      const moved = to.startsAt !== was.startsAt;
      const run = undoing(result, async () => (await moveEvent(event.id, was)).ok, Boolean(scoped.scope));
      const text = moved ? "Event moved" : "End time changed";
      if (run) notify(text, { undo: { run, done: moved ? "Move undone" : "Change undone" } });
      else notify(text);
    });
  };

  // A deadline comes with the reason the person gave, which goes to the audit log.
  // An occurrence of a series asks first which events go; they leave the week at once.
  const remove = (event: WeekEvent, reason?: string) => {
    const deadline = event.kind === "deadline";
    const key = eventKey(event);
    const gone = (scope?: Scope): EventPatch => {
      const series = event.seriesId && scope && scope !== "this" ? { id: event.seriesId, ...(scope === "following" ? { from: event.occurrence! } : {}) } : undefined;
      return { id: key, gone: true, ...(series ? { series } : {}) };
    };
    // The card has closed by the time the question is answered: the keyboard goes to the next event that stays.
    // An event listed behind a day's "N more" has no block of its own: the keyboard goes back to that line's day.
    const from = blockOf(key) ?? (open?.type === "event" && eventKey(open.event) === key ? open.from : null);
    const returnTo = (scope: Scope | null) => {
      if (!scope) return from;
      const staying = new Set(patched(items?.events ?? [], [gone(scope)], viewerId).map(eventKey));
      return blockAfter(key, (k) => staying.has(k), from);
    };
    setCard(null);
    startEdit(async () => {
      const scoped = await scopeOf(event, "Delete repeating event", scopesFor(event), { returnTo });
      if (!scoped) return;
      patchEvent(gone(scoped.scope));
      const failed = { ok: false as const, message: `Couldn't delete the ${deadline ? "deadline" : "event"}. Try again.` };
      const result: EventResult = await (scoped.scope ? deleteEvent(event.id, undefined, scoped) : deadline ? deleteEvent(event.id, reason) : deleteEvent(event.id)).catch(
        () => failed,
      );
      if (!result.ok) {
        notify(result.message, { tone: "danger" });
        return;
      }
      const run = undoing(result, async () => (await restoreEvent(event.id)).ok, Boolean(scoped.scope));
      const text = deadline ? "Deadline deleted" : "Event deleted";
      if (run) notify(text, { undo: { run, done: deadline ? "Deadline restored" : "Event restored" } });
      else notify(text);
    });
  };

  // Mark done draws at once (the card and the grid say so); if the save fails, it springs back and the toast says why.
  /** The event's meeting in Meetings, found or made: the same one however it's opened (M7, slice 3). */
  const openMeeting = async (event: WeekEvent) => {
    const result = await openMeetingForEvent(event.id, event.occurrence);
    if (result.ok) router.push(`/meetings/${result.id}`);
    else notify(result.message, { tone: "danger" });
  };
  const markDone = (event: WeekEvent, done: boolean) => {
    startEdit(async () => {
      patchEvent({ id: eventKey(event), done: done ? { at: new Date().toISOString(), by: { id: viewerId, name: "you" } } : null });
      const result = await markDeadlineDone(event.id, done).catch(() => ({ ok: false as const, message: "Couldn't save the deadline. Try again." }));
      if (!result.ok) {
        notify(result.message, { tone: "danger" });
        return;
      }
      notify(done ? "Deadline marked done" : "Deadline marked not done", {
        undo: { run: async () => (await markDeadlineDone(event.id, !done)).ok, done: "Change undone" },
      });
    });
  };
  // A critical deadline's check (Slice 7a) waits for the database, which decides who may and whether the dates match.
  // A stale card reloads, so the attorney checks what it rests on now.
  const confirm = async (event: WeekEvent, check: { date: string; basis: string }) => {
    const hash = event.deadline?.review?.hash ?? "";
    const result: ConfirmResult = await confirmDeadline({ id: event.id, hash, date: check.date, basis: check.basis }).catch(() => ({
      ok: false,
      message: "Couldn't confirm the date. Try again.",
    }));
    if (result.ok) {
      notify(result.verdict === "confirmed" ? "Date confirmed" : "Dates disagree: the responsible attorneys are told");
      router.refresh();
    } else if (result.stale) router.refresh();
    return result;
  };
  // An answer draws at once (the card and the grid say so); if the save fails, it springs back and the toast says why.
  // A note goes with the answer as it stands; Undo puts back the answer and note there were.
  // An answer to an occurrence of a series asks first: this event, or all of them.
  const answer = (event: WeekEvent, response: GuestResponse, note?: string) => {
    const was = { response: event.myResponse ?? "needs_action", note: event.guests.find((g) => g.id === viewerId)?.note ?? null };
    startEdit(async () => {
      const scoped = await scopeOf(event, "Answer repeating event", ["this", "all"]);
      if (!scoped) return;
      const series = scoped.scope === "all" && event.seriesId ? { series: event.seriesId } : {};
      patchEvent({ id: eventKey(event), response, ...(note === undefined ? {} : { note: note || null }), ...series });
      const failed = { ok: false as const, message: "Couldn't save your answer. Try again." };
      const options = scoped.scope ? { scope: scoped.scope as "this" | "all", at: scoped.at } : null;
      const result: EventResult = await (options ? respond(event.id, response, note, options) : note === undefined ? respond(event.id, response) : respond(event.id, response, note)).catch(
        () => failed,
      );
      if (!result.ok) {
        notify(result.message, { tone: "danger" });
        return;
      }
      const run = undoing(result, async () => (await respond(event.id, was.response, was.note ?? "")).ok, Boolean(options));
      const text = note === undefined ? ANSWERED[response] : "Note saved";
      if (run) notify(text, { undo: { run, done: note === undefined ? "Answer undone" : "Change undone" } });
      else notify(text);
    });
  };
  // A deadline can't slip quietly, so a hidden Deadlines calendar says so above the week until it's shown again.
  const deadlinesHidden = byId.has("deadlines") && !shown("deadlines");
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div role="status">
        {data.cut && current ? (
          <p className="border-b border-warn-line bg-warn-soft px-4 py-1.5 text-sm text-ink md:px-6">{cutNotice(data.cut, frame.view)}
          </p>
        ) : null}
        {deadlinesHidden ? (
          <div className="flex items-center gap-2 border-b border-warn-line bg-warn-soft px-4 py-1.5 text-sm text-ink md:px-6">
            <EyeOff aria-hidden className="size-4 shrink-0 text-warn-mark" />
            <span className="min-w-0 flex-1">Deadlines are hidden</span>
            <Button variant="secondary" size="sm" onClick={onShowDeadlines}>
              Show
            </Button>
          </div>
        ) : null}
      </div>
      <OnScreen
        {...frame}
        {...ways}
        now={now ?? data.now}
        items={items}
        colorOf={colorOf}
        taskColor={byId.get("tasks")?.color ?? "slate"}
        onToggleTask={onToggleTask}
        onOpenEvent={(event, from) => {
          setDraft(null);
          setCard({ type: "event", event, from });
        }}
        onOpenBusy={(busy, from) => {
          setDraft(null);
          setCard({ type: "busy", busy, from });
        }}
        draft={draft?.draft ?? null}
        draftRef={draftBlock}
        onCreate={(next) => {
          setCard(null);
          setDraft((d) => ({ n: (d?.n ?? 0) + 1, draft: next }));
        }}
        canMove={mine}
        onMove={move}
        onEdit={edit}
        hours={data.hours}
      />
      <EventCard
        target={open}
        timeZone={timeZone}
        colorOf={colorOf}
        onClose={() => setCard(null)}
        canEdit={mine}
        onEdit={edit}
        onDuplicate={duplicate}
        onDelete={remove}
        today={today}
        viewerId={viewerId}
        onDone={markDone}
        onConfirm={confirm}
        onRespond={answer}
        onMeeting={openMeeting}
        onPrep={
          prep
            ? (event) => {
                setCard(null);
                setPreparing({ event, from: open?.from ?? null });
              }
            : undefined
        }
        recap={recap}
        now={now}
      />
      {preparing ? (
        <PrepBrief
          key={eventKey(preparing.event)}
          event={preparing.event}
          viewerId={viewerId}
          timeZone={timeZone}
          onClose={() => setPreparing(null)}
          // The button it was opened from went with the card.
          onCloseAutoFocus={(e) => {
            const back = landing(blockOf(eventKey(preparing.event)) ?? preparing.from);
            if (!back) return;
            e.preventDefault();
            back.focus({ preventScroll: true });
          }}
        />
      ) : null}
      {question}
      <QuickCreate
        key={draft?.n ?? 0}
        draft={draft?.draft ?? null}
        anchor={draftBlock}
        timeZone={timeZone}
        onClose={() => setDraft(null)}
        onSaved={(_, kind) => {
          const day = draft?.draft.day;
          setDraft(null);
          // Typed in words, it can be on a day that isn't on screen.
          notify(`${kind === "deadline" ? "Deadline" : "Event"} saved${day && !days.includes(day) ? ` for ${longDay(day)}` : ""}`);
        }}
        onMore={(fields) => router.push(newEventHref(fields))}
        members={calendars.filter((c) => c.group === "firm").map((c) => ({ id: c.id.slice(7), name: c.name }))}
        organizerId={viewerId}
        initialGuests={meeting}
        inWords={inWords}
        onDraft={(next) => setDraft((d) => d && { ...d, draft: next })}
      />
    </div>
  );
}

/** Whether the days read are the days on screen: views that share their first day and their length show the same events. */
const sameDays = (read: string[], shown: string[]) => read[0] === shown[0] && read.length === shown.length;

/** The week's events with the changes on their way applied. */
function patched(events: WeekEvent[], edits: EventPatch[], viewerId: string): WeekEvent[] {
  return edits.reduce((list, p) => {
    if ("gone" in p) {
      const s = p.series;
      return list.filter((e) => eventKey(e) !== p.id && !(s && e.seriesId === s.id && (!s.from || (e.occurrence ?? "") >= s.from)));
    }
    if ("done" in p) return list.map((e) => (eventKey(e) === p.id && e.deadline ? { ...e, deadline: { ...e.deadline, done: p.done } } : e));
    if ("response" in p) {
      return list.map((e) =>
        eventKey(e) === p.id || (p.series && e.seriesId === p.series)
          ? {
              ...e,
              myResponse: p.response,
              guests: e.guests.map((g) => (g.id === viewerId ? { ...g, response: p.response, ...(p.note === undefined ? {} : { note: p.note }) } : g)),
            }
          : e,
      );
    }
    return list.map((e) => (eventKey(e) === p.id ? { ...e, startsAt: p.startsAt, endsAt: p.endsAt } : e));
  }, events);
}

/** Meet with's colleagues, and whether it was Meet with that showed their calendar. */
type Meeting = Named & { showed: boolean };

/** Meet with's people as this tab kept them; anything that isn't a list of them reads as no one. */
function meetingFrom(stored: string): Meeting[] {
  if (!stored) return [];
  try {
    const list: unknown = JSON.parse(stored);
    if (!Array.isArray(list)) return [];
    return list
      .filter((m): m is Meeting => typeof m?.id === "string" && typeof m?.name === "string" && typeof m?.showed === "boolean")
      .slice(0, MAX_GUESTS)
      .map(({ id, name, showed }) => ({ id, name, showed }));
  } catch {
    return [];
  }
}

/**
 * The full editor for something new. With today on screen an event leaves its time to the editor (the next half hour)
 * and a deadline is for today; else they're on the day shown, an event at 9 AM. A deadline has no guests.
 */
function newEventWith(meeting: Named[], kind: "meeting" | "deadline", on: { today: string } | { day: string; timeZone: string }): string {
  const params = new URLSearchParams();
  if (kind === "deadline") {
    const day = "today" in on ? on.today : on.day;
    for (const [k, v] of Object.entries({ kind, allDay: "true", start: day, end: addDays(day, 1) })) params.set(k, v);
  } else {
    if ("day" in on) {
      const { startsAt, endsAt } = timedAt(on.day, 9 * 60, 10 * 60, on.timeZone);
      for (const [k, v] of Object.entries({ kind, allDay: "false", start: startsAt, end: endsAt })) params.set(k, v);
    }
    for (const m of meeting) params.append("guest", m.id);
  }
  return params.size ? `/calendar/event/new?${params}` : "/calendar/event/new";
}

/** The full editor for a new event, filled in with what quick create had. */
export function newEventHref(f: QuickFields): string {
  const params = new URLSearchParams({ kind: f.kind, allDay: String(f.allDay) });
  if (f.title) params.set("title", f.title);
  params.set("start", (f.allDay ? f.startDate : f.startsAt)!);
  params.set("end", (f.allDay ? f.endDate : f.endsAt)!);
  if (f.location) params.set("location", f.location);
  if (f.description) params.set("description", f.description);
  if (f.matterId) params.set("matter", f.matterId);
  for (const id of f.guestIds) params.append("guest", id);
  return `/calendar/event/new?${params}`;
}

/** What the notice says when the calendar read only part of what's there. */
function cutNotice(cut: Exclude<CalendarWeek["cut"], false>, view: View): string {
  if (cut === "tasks") return "Too many tasks to show them all. Open fewer days to see the rest.";
  if (cut === "busy") return "Too many busy times to show them all. Hide a colleague's calendar to see the rest.";
  return view === "year" ? "Too many deadlines to mark them all. Open a month to see its own." : "Too many events to show them all. Deadlines come first. Hide a calendar to see the rest.";
}

/**
 * The open card, with its event as the week now has it (a refresh may have changed it); null once the event is off
 * screen, so moving the week or hiding its calendar closes the card.
 */
function onScreen(card: CardTarget | null, items: { events: WeekEvent[]; busy: BusyBlock[] } | null): CardTarget | null {
  if (!card || !items) return null;
  if (card.type === "event") {
    const event = items.events.find((e) => eventKey(e) === eventKey(card.event));
    return event ? (event === card.event ? card : { ...card, event }) : null;
  }
  const busy = items.busy.find((b) => b.key === card.busy.key);
  return busy ? (busy === card.busy ? card : { ...card, busy }) : null;
}

/** The calendar couldn't be read: the view's frame, and a way to try again. */
function Unread({ onRetry, ...frame }: Frame & Ways & { onRetry: () => void }) {
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <OnScreen {...frame} {...EMPTY} />
      <div role="alert" className="absolute inset-x-0 top-28 mx-auto flex w-fit items-center gap-3 surface-menu px-4 py-2.5 text-sm text-ink">
        Couldn&apos;t load the calendar.
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="grid gap-2 px-2" aria-hidden>
      <Skeleton className="h-3 w-24" />
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  );
}
