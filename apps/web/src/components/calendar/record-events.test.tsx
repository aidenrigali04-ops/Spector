// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundEvent, RecordEvents } from "@/server/calendar/search";
import { DANA, NY, SAM, TODAY } from "./fixtures";

/*
 * A client's or a matter's events on its record (M2, Slice 5d's records part): the next few under Upcoming, every one
 * on the Events tab, each opening its card on the calendar.
 */

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...props }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...props}>
      {children}
    </a>
  ),
}));

const { RecordEventList, UpcomingEvents, UPCOMING_SHOWN } = await import("./record-events");

let n = 0;
const anEvent = (extra: Partial<FoundEvent> = {}): FoundEvent => ({
  id: `00000000-0000-4000-8000-0000000000${String(++n).padStart(2, "0")}`,
  kind: "hearing",
  title: "Hearing: motion to compel",
  allDay: false,
  startsAt: "2026-12-16T14:30:00.000Z",
  endsAt: "2026-12-16T15:30:00.000Z",
  startDate: null,
  endDate: null,
  location: "60 Centre Street",
  client: { id: "c1", name: "Bellhaven Marine Supply Inc." },
  matter: { id: "m1", name: "Bellhaven contract dispute" },
  organizer: { id: DANA, name: "Dana Okafor" },
  seriesId: null,
  occurrence: null,
  repeats: null,
  done: false,
  private: false,
  review: null,
  ...extra,
});
const events = (upcoming: FoundEvent[] = [], past: FoundEvent[] = [], extra: Partial<RecordEvents> = {}): RecordEvents => ({
  upcoming,
  past,
  more: { upcoming: false, past: false },
  viewerId: DANA,
  today: TODAY,
  timeZone: NY,
  clock: "12",
  ...extra,
});

let root: Root | undefined;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  n = 0;
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host.remove();
});

function render(ui: React.ReactNode) {
  root = createRoot(host);
  act(() => root!.render(ui));
}
const rows = () => [...host.querySelectorAll<HTMLAnchorElement>("a[data-result]")];

describe("UpcomingEvents", () => {
  it("lists the next five, each opening its card on the calendar, and offers the rest on the Events tab", () => {
    const onAll = vi.fn();
    const next = Array.from({ length: 7 }, (_, i) => anEvent({ title: `Event ${i + 1}` }));
    render(<UpcomingEvents own="c1" events={events(next)} onAll={onAll} />);
    expect(rows().map((a) => a.textContent)).toEqual(next.slice(0, UPCOMING_SHOWN).map((e) => expect.stringContaining(e.title)));
    expect(rows()[0]!.getAttribute("href")).toBe(`/calendar?date=2026-12-16&event=${next[0]!.id}`);
    expect(rows()[0]!.getAttribute("data-prefetch")).toBe("false");
    expect(host.textContent).toContain("On the calendar");
    const all = [...host.querySelectorAll("button")].find((b) => b.textContent === "All events")!;
    act(() => all.click());
    expect(onAll).toHaveBeenCalledOnce();
  });

  it("offers no way to the rest when all of them show, and shows nothing when nothing is coming up", () => {
    render(<UpcomingEvents own="c1" events={events([anEvent()], [anEvent({ title: "Kickoff" })])} onAll={() => {}} />);
    expect(rows()).toHaveLength(1);
    expect(host.querySelector("button")).toBeNull();
    act(() => root!.render(<UpcomingEvents own="c1" events={events([], [anEvent()])} onAll={() => {}} />));
    expect(host.innerHTML).toBe("");
  });

  it("says so when the events couldn't be read", () => {
    render(<UpcomingEvents own="c1" events={null} onAll={() => {}} />);
    expect(host.textContent).toBe("Couldn’t load this record’s events. Reload the page to try again.");
  });

  it("opens a repeating event at its own occurrence", () => {
    const series = anEvent({ seriesId: "00000000-0000-4000-8000-0000000000aa", occurrence: "2026-12-16T14:30:00.000Z", repeats: "Weekly on Wednesday" });
    series.id = series.seriesId!;
    render(<UpcomingEvents own="c1" events={events([series])} onAll={() => {}} />);
    expect(rows()[0]!.getAttribute("href")).toBe(`/calendar?date=2026-12-16&event=${series.id}&at=${encodeURIComponent(series.occurrence!)}`);
    expect(rows()[0]!.textContent).toContain("Weekly on Wednesday");
  });
});

describe("RecordEventList", () => {
  it("lists what's coming up, then what's past, with whose each is when it isn't the viewer's", () => {
    render(
      <RecordEventList
        own="c1"
        events={events([anEvent({ title: "Settlement conference" })], [anEvent({ title: "Kickoff", organizer: { id: SAM, name: "Sam Reyes" }, startsAt: "2025-11-04T15:00:00.000Z", endsAt: "2025-11-04T16:00:00.000Z" })])}
        empty="No events on this matter yet."
      />,
    );
    const [coming, past] = [...host.querySelectorAll("section")];
    expect(coming!.getAttribute("aria-label")).toBe("Coming up");
    expect(coming!.textContent).toContain("Settlement conference");
    expect(coming!.textContent).not.toContain("Dana Okafor");
    expect(past!.getAttribute("aria-label")).toBe("Past");
    expect(past!.textContent).toContain("Kickoff");
    expect(past!.textContent).toContain("Sam Reyes");
    // Not this year: the year shows.
    expect(past!.textContent).toContain("2025");
    expect(host.textContent).not.toContain("Add event");
  });

  it("on a matter, offers Add event, on the list and when it's empty", () => {
    const href = "/calendar/event/new?matter=m1";
    render(<RecordEventList own="c1" events={events([anEvent()])} empty="No events on this matter yet." addHref={href} />);
    expect(host.querySelector(`a[href="${href}"]`)?.textContent).toBe("Add event");
    act(() => root!.render(<RecordEventList own="c1" events={events()} empty="No events on this matter yet." addHref={href} />));
    expect(host.textContent).toContain("No events on this matter yet.");
    expect(host.querySelector(`a[href="${href}"]`)?.textContent).toBe("Add event");
  });

  it("says when a list is cut short, and when the events couldn't be read", () => {
    render(<RecordEventList own="c1" events={events([anEvent()], [anEvent()], { more: { upcoming: true, past: true } })} empty="" />);
    expect(host.textContent).toContain("Showing the next 1. Search the calendar for the rest.");
    expect(host.textContent).toContain("Showing the latest 1. Search the calendar for the rest.");
    act(() => root!.render(<RecordEventList own="c1" events={null} empty="" />));
    expect(host.textContent).toBe("Couldn’t load this record’s events. Reload the page to try again.");
  });

  it("leaves out the record's own name: a matter's on its own record, a client's own events on the client's", () => {
    const lunch = anEvent({ title: "Lunch", matter: null });
    render(<RecordEventList own="m1" events={events([anEvent(), lunch])} empty="" />);
    expect(rows()[0]!.textContent).not.toContain("Bellhaven contract dispute");
    expect(rows()[1]!.textContent).toContain("Bellhaven Marine Supply Inc.");
    act(() => root!.render(<RecordEventList own="c1" events={events([anEvent(), lunch])} empty="" />));
    expect(rows()[0]!.textContent).toContain("Bellhaven contract dispute");
    expect(rows()[1]!.textContent).not.toContain("Bellhaven Marine Supply Inc.");
  });

  it("draws times on the person's own clock", () => {
    render(<RecordEventList own="c1" events={events([anEvent()], [], { clock: "24" })} empty="" />);
    expect(rows()[0]!.textContent).toMatch(/09:30\s*–\s*10:30/);
  });
});
