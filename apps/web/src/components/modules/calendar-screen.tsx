import { Chip } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flag,
  Gavel,
  Link2,
  Plus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { BOOKING, CALENDAR_EVENTS, type EventKind } from "./sample-data";
import { Facts, InertButton, ModuleScreen, PageHeader, Panel, PillGroup } from "./shared";

/*
 * Each type's colour (the event tokens, never a status hue): the icon's colour, and on an event a 2px
 * bar and a faint tint, so the month reads like the legend. Text stays the foreground colour.
 */
const KIND: Record<
  EventKind,
  { label: string; icon: LucideIcon; className: string; block: string }
> = {
  court: {
    label: "Court date",
    icon: Gavel,
    className: "text-event-court",
    block: "border-event-court bg-event-court/10",
  },
  deadline: {
    label: "Deadline",
    icon: Flag,
    className: "text-event-deadline",
    block: "border-event-deadline bg-event-deadline/10",
  },
  meeting: {
    label: "Meeting",
    icon: Users,
    className: "text-event-meeting",
    block: "border-event-meeting bg-event-meeting/10",
  },
  consultation: {
    label: "Consultation",
    icon: CalendarCheck,
    className: "text-event-consultation",
    block: "border-event-consultation bg-event-consultation/10",
  },
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TODAY = 6;

/** December 2026 from Monday Nov 30 to Sunday Jan 3: five weeks. `inMonth` false for the spill days. */
const CELLS: { day: number; inMonth: boolean }[] = [
  { day: 30, inMonth: false },
  ...Array.from({ length: 31 }, (_, i) => ({ day: i + 1, inMonth: true })),
  { day: 1, inMonth: false },
  { day: 2, inMonth: false },
  { day: 3, inMonth: false },
];

const VIEWS = ["Day", "Week", "Month", "Agenda"];

/** Calendar: a month of matter deadlines, court dates and meetings, and the booking link for consultations. */
export function CalendarScreen() {
  return (
    <ModuleScreen>
      <PageHeader
        purpose="Court dates and deadlines beside meetings, each tied to its matter."
        action="New event"
        icon={Plus}
      />

      {/* The month takes the full width so each day can show its events; the booking link sits below. */}
      <Panel
        title="December 2026"
        actions={
          <>
            <InertButton size="icon" variant="ghost" aria-label="Previous month">
              <ChevronLeft aria-hidden />
            </InertButton>
            <InertButton size="icon" variant="ghost" aria-label="Next month">
              <ChevronRight aria-hidden />
            </InertButton>
            <PillGroup label="View" options={VIEWS} selected="Month" />
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Legend />
          {/* The month grid needs room; a narrow frame gets the same month as an agenda. */}
          <div className="hidden @3xl:block">
            <MonthGrid />
          </div>
          <div className="@3xl:hidden">
            <Agenda />
          </div>
        </div>
      </Panel>

      <Panel
        title="Booking link"
        description={BOOKING.title}
        actions={
          <InertButton size="sm">
            <Copy aria-hidden />
            Copy link
          </InertButton>
        }
      >
        <div className="grid gap-6 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <p className="flex items-center gap-2 text-sm break-all">
              <Link2 aria-hidden className="size-4 shrink-0 text-muted" />
              {BOOKING.link}
            </p>
            <Facts
              className="@xl:flex-row @xl:gap-8"
              items={[
                { label: "Length", value: BOOKING.length },
                { label: "Working hours", value: BOOKING.hours },
                { label: "Buffer", value: BOOKING.buffer },
              ]}
            />
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted">Next open times</p>
            <ul className="flex flex-wrap gap-2">
              {BOOKING.slots.map((slot) => (
                <li key={slot}>
                  <Chip label={slot} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Panel>
    </ModuleScreen>
  );
}

function Legend() {
  return (
    <ul aria-label="Event types" className="flex flex-wrap gap-x-4 gap-y-2">
      {Object.values(KIND).map((k) => (
        <li key={k.label} className="flex items-center gap-1 text-xs text-muted">
          <k.icon aria-hidden className={cn("size-3.5", k.className)} />
          {k.label}
        </li>
      ))}
    </ul>
  );
}

function MonthGrid() {
  return (
    <div
      role="table"
      aria-label="December 2026"
      className="overflow-hidden rounded-md border border-line"
    >
      <div role="row" className="grid grid-cols-7 border-b border-line bg-surface">
        {WEEKDAYS.map((d) => (
          <div key={d} role="columnheader" className="px-2 py-2 text-xs font-medium text-muted">
            {d}
          </div>
        ))}
      </div>
      {Array.from({ length: CELLS.length / 7 }, (_, w) => (
        <div key={w} role="row" className="grid grid-cols-7 border-b border-line last:border-b-0">
          {CELLS.slice(w * 7, w * 7 + 7).map((c, i) => {
            const events = c.inMonth ? CALENDAR_EVENTS.filter((e) => e.day === c.day) : [];
            const today = c.inMonth && c.day === TODAY;
            return (
              <div
                key={`${w}-${i}`}
                role="cell"
                className={cn(
                  "flex min-h-24 min-w-0 flex-col gap-1 border-r border-line p-1 last:border-r-0",
                  !c.inMonth && "bg-surface",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-6 items-center justify-center rounded-full text-xs",
                    today
                      ? "bg-cta font-medium text-cta-fg"
                      : c.inMonth
                        ? "text-ink"
                        : "text-muted",
                  )}
                >
                  {c.day}
                  {today ? <span className="sr-only">, today</span> : null}
                </span>
                {events.map((e) => {
                  const k = KIND[e.kind];
                  return (
                    <span
                      key={e.title}
                      data-kind={e.kind}
                      className={cn(
                        "flex min-w-0 flex-col gap-1 rounded-sm border-l-2 p-1 text-xs",
                        k.block,
                      )}
                      title={`${e.title} · ${e.matter}`}
                    >
                      <span className="flex min-w-0 items-center gap-1 text-muted">
                        <k.icon aria-hidden className={cn("size-3 shrink-0", k.className)} />
                        <span className="sr-only">{k.label}, </span>
                        <span className="whitespace-nowrap tabular-nums">{e.time}</span>
                      </span>
                      <span className="line-clamp-3 min-w-0 hyphens-auto text-ink">{e.title}</span>
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Agenda() {
  return (
    <ol className="flex flex-col border-t border-line">
      {CALENDAR_EVENTS.map((e) => {
        const k = KIND[e.kind];
        return (
          <li key={e.title} className="flex items-start gap-3 border-b border-line py-3">
            <span className="w-16 shrink-0 text-sm font-medium">Dec {e.day}</span>
            <k.icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", k.className)} />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="text-sm">{e.title}</span>
              <span className="text-xs text-muted">
                {k.label} · {e.time} · {e.matter}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
