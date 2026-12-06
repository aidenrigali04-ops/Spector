import { cn } from "@/lib/cn";
import { CalendarCheck, ChevronLeft, ChevronRight, Copy, Flag, Gavel, Link2, Plus, Users, type LucideIcon } from "lucide-react";
import { BOOKING, CALENDAR_EVENTS, type EventKind } from "./sample-data";
import { Facts, InertButton, ModuleScreen, PageHeader, Panel } from "./shared";

const KIND: Record<EventKind, { label: string; icon: LucideIcon; className: string }> = {
  court: { label: "Court date", icon: Gavel, className: "text-foreground" },
  deadline: { label: "Deadline", icon: Flag, className: "text-status-review-fg" },
  meeting: { label: "Meeting", icon: Users, className: "text-primary" },
  consultation: { label: "Consultation", icon: CalendarCheck, className: "text-status-verified-fg" },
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
        title="Calendar"
        purpose="Court dates and deadlines beside meetings, each tied to its matter."
        action="New event"
        icon={Plus}
      />

      <div className="grid gap-6 @5xl:grid-cols-[minmax(0,1fr)_18rem]">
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
              <div role="group" aria-label="View" className="flex gap-1">
                {VIEWS.map((v) => (
                  <InertButton
                    key={v}
                    size="sm"
                    variant={v === "Month" ? "secondary" : "ghost"}
                    aria-pressed={v === "Month"}
                    className={cn(v === "Month" && "border border-border")}
                  >
                    {v}
                  </InertButton>
                ))}
              </div>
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

        <Panel title="Booking link" description={BOOKING.title} className="self-start">
          <div className="flex flex-col gap-4">
            <p className="flex items-center gap-2 text-small break-all">
              <Link2 aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              {BOOKING.link}
            </p>
            <Facts
              items={[
                { label: "Length", value: BOOKING.length },
                { label: "Working hours", value: BOOKING.hours },
                { label: "Buffer", value: BOOKING.buffer },
              ]}
            />
            <div className="flex flex-col gap-2">
              <p className="text-caption text-muted-foreground">Next open times</p>
              <ul className="flex flex-wrap gap-2">
                {BOOKING.slots.map((s) => (
                  <li key={s} className="inline-flex h-7 items-center rounded-full border border-border bg-secondary px-3 text-small">
                    {s}
                  </li>
                ))}
              </ul>
            </div>
            <InertButton size="sm" className="self-start">
              <Copy aria-hidden />
              Copy link
            </InertButton>
          </div>
        </Panel>
      </div>
    </ModuleScreen>
  );
}

function Legend() {
  return (
    <ul aria-label="Event types" className="flex flex-wrap gap-x-4 gap-y-2">
      {Object.values(KIND).map((k) => (
        <li key={k.label} className="flex items-center gap-1 text-caption text-muted-foreground">
          <k.icon aria-hidden className={cn("size-3.5", k.className)} />
          {k.label}
        </li>
      ))}
    </ul>
  );
}

function MonthGrid() {
  return (
    <div role="table" aria-label="December 2026" className="overflow-hidden rounded-control border border-border">
      <div role="row" className="grid grid-cols-7 border-b border-border bg-muted">
        {WEEKDAYS.map((d) => (
          <div key={d} role="columnheader" className="px-2 py-2 text-caption font-medium text-muted-foreground">
            {d}
          </div>
        ))}
      </div>
      {Array.from({ length: CELLS.length / 7 }, (_, w) => (
        <div key={w} role="row" className="grid grid-cols-7 border-b border-border last:border-b-0">
          {CELLS.slice(w * 7, w * 7 + 7).map((c, i) => {
            const events = c.inMonth ? CALENDAR_EVENTS.filter((e) => e.day === c.day) : [];
            const today = c.inMonth && c.day === TODAY;
            return (
              <div
                key={`${w}-${i}`}
                role="cell"
                className={cn("flex min-h-24 min-w-0 flex-col gap-1 border-r border-border p-2 last:border-r-0", !c.inMonth && "bg-muted")}
              >
                <span
                  className={cn(
                    "inline-flex size-6 items-center justify-center rounded-full text-caption",
                    today ? "bg-primary font-medium text-primary-foreground" : c.inMonth ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {c.day}
                  {today ? <span className="sr-only">, today</span> : null}
                </span>
                {events.map((e) => {
                  const k = KIND[e.kind];
                  return (
                    <span key={e.title} className="flex min-w-0 items-start gap-1 rounded-sm bg-accent px-1 py-1 text-caption" title={e.matter}>
                      <k.icon aria-hidden className={cn("mt-0.5 size-3 shrink-0", k.className)} />
                      <span className="min-w-0 truncate">
                        <span className="sr-only">{k.label}: </span>
                        {e.time} {e.title}
                      </span>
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
    <ol className="flex flex-col border-t border-border">
      {CALENDAR_EVENTS.map((e) => {
        const k = KIND[e.kind];
        return (
          <li key={e.title} className="flex items-start gap-3 border-b border-border py-3">
            <span className="w-12 shrink-0 text-small font-medium">Dec {e.day}</span>
            <k.icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", k.className)} />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="text-small">{e.title}</span>
              <span className="text-caption text-muted-foreground">
                {k.label} · {e.time} · {e.matter}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
