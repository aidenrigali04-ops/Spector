// @vitest-environment jsdom
import type { EventSearch as Search } from "@spector/core";
import { act, Activity } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { forgetPersistentStateForTests } from "@/lib/use-persistent-state";
import type { FoundEvent, FoundEvents } from "@/server/calendar/search";
import { DANA, NY, SAM, TODAY } from "./fixtures";

/*
 * The calendar's search page (M2, Slice 5b): results that follow typing, the filters, the keyboard from the field to
 * a result and back, and the search still there after looking at one.
 */

const push = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => "/calendar/search", useRouter: () => ({ push }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...props }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...props}>
      {children}
    </a>
  ),
}));

const { EventSearch } = await import("./event-search");
const { typeAhead } = await import("./type-ahead");

const anEvent = (extra: Partial<FoundEvent> = {}): FoundEvent => ({
  id: "00000000-0000-4000-8000-0000000000e1",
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
const found = (upcoming: FoundEvent[] = [], past: FoundEvent[] = [], more = { upcoming: false, past: false }): FoundEvents => ({ upcoming, past, more });

/** Each search sent, and the way to answer it. */
let asked: { search: Search; answer: (body: FoundEvents | null) => Promise<void>; aborted: () => boolean }[] = [];
let root: Root | undefined;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  forgetPersistentStateForTests();
  sessionStorage.clear();
  asked = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    expect(url).toBe("/api/calendar/search");
    expect(init.method).toBe("POST");
    return new Promise<Response>((resolve) => {
      asked.push({
        search: JSON.parse(init.body as string) as Search,
        aborted: () => init.signal!.aborted,
        answer: (body) =>
          act(async () => {
            resolve(body ? Response.json(body) : Response.json({ error: "unavailable" }, { status: 500 }));
            await vi.advanceTimersByTimeAsync(0);
          }),
      });
    });
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Options = { viewerId?: string; phone?: boolean };
async function render(options: Options = {}) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await show("visible", options);
}
/** Next keeps a page that was left, hidden, and shows the same one again after Back. */
async function show(mode: "visible" | "hidden", { viewerId = DANA, phone = false }: Options = {}) {
  await act(async () => {
    root!.render(
      <Activity mode={mode}>
        <TooltipProvider>
          <EventSearch
            viewerId={viewerId}
            today={TODAY}
            timeZone={NY}
            phone={phone}
            people={[{ id: SAM, name: "Sam Reyes" }]}
            matters={[{ id: "5eed0000-0000-4000-8000-00000000a771", name: "Bellhaven contract dispute" }]}
          />
        </TooltipProvider>
      </Activity>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  // Its effects have run by now, and the field has the keyboard a moment after them.
  await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
}
async function again(options: Parameters<typeof render>[0] = {}) {
  act(() => root!.unmount());
  host.remove();
  await render(options);
}
const field = () => document.querySelector<HTMLInputElement>("input[type='search']")!;
const labelled = (name: string) => document.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
const button = (text: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === text);
const results = () => [...document.querySelectorAll<HTMLAnchorElement>("[data-result]")];
const setValue = (input: HTMLInputElement, text: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
const type = (text: string, input = field()) => act(async () => setValue(input, text));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const press = (key: string, target: EventTarget = document.activeElement ?? document.body) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
const click = (el: Element) =>
  act(async () => {
    (el as HTMLElement).click();
    await vi.advanceTimersByTimeAsync(0);
  });

describe("searching", () => {
  it("starts in the field, says what it looks through, and asks for nothing", async () => {
    await render();
    expect(document.activeElement).toBe(field());
    expect(asked).toHaveLength(0);
    expect(field().placeholder).toBe("Search titles, guests, matters");
  });

  it("follows typing after a pause, once, without putting the words in the address", async () => {
    await render();
    await type("mot");
    await type("motion");
    expect(asked).toHaveLength(0);
    await wait(250);
    expect(asked.map((a) => a.search)).toEqual([{ q: "motion", calendar: null, kind: null, from: null, to: null }]);
    expect(push).not.toHaveBeenCalled();
    await asked[0]!.answer(found([anEvent()], [anEvent({ id: "p1", title: "Kickoff", startsAt: "2025-12-01T15:00:00.000Z", endsAt: "2025-12-01T16:00:00.000Z" })]));
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Coming up", "Past"]);
    expect(results()).toHaveLength(2);
    expect(results()[0]!.textContent).toContain("Hearing: motion to compel");
    expect(results()[0]!.textContent).toContain("Wed, Dec 16");
    expect(results()[0]!.textContent).toContain("9:30 – 10:30 AM");
    expect(results()[0]!.textContent).toContain("Bellhaven contract dispute");
    // Another year's date says so.
    expect(results()[1]!.textContent).toContain("Mon, Dec 1, 2025");
    expect(document.querySelector("[role='status']")!.textContent).toBe("2 events found");
  });

  it("has what was typed while it opened, in place of the last search, and goes on from there", async () => {
    await render();
    await type("lease");
    await wait(250);
    act(() => root!.unmount());
    host.remove();
    typeAhead();
    for (const key of ["/", "m", "o", "t", " "]) window.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
    await render();
    expect(field().value).toBe("mot ");
    expect(document.activeElement).toBe(field());
    await wait(250);
    expect(asked.at(-1)!.search.q).toBe("mot");
  });

  it("opens on the field when search is asked for again, not on the result last opened", async () => {
    await render();
    await type("lease");
    await wait(250);
    await asked.at(-1)!.answer(found([anEvent()]));
    await click(results()[0]!);
    typeAhead();
    await again();
    await wait(0);
    expect(document.activeElement).toBe(field());
    // Back, later, has no result to go to.
    await again();
    await wait(0);
    expect(document.activeElement).toBe(field());
  });

  it("opens with the last search selected, so typing starts a new one", async () => {
    await render();
    await type("lease");
    await wait(250);
    await again();
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 5]);
  });

  it("searches at once on Enter", async () => {
    await render();
    await type("lease");
    await press("Enter", field());
    expect(asked.map((a) => a.search.q)).toEqual(["lease"]);
    await wait(250);
    expect(asked).toHaveLength(1);
  });

  it("never lets a slow earlier answer replace a later one", async () => {
    await render();
    await type("mo");
    await wait(250);
    await type("motion");
    await wait(250);
    expect(asked).toHaveLength(2);
    expect(asked[0]!.aborted()).toBe(true);
    await asked[1]!.answer(found([anEvent({ title: "The right one" })]));
    await asked[0]!.answer(found([anEvent({ title: "A stale one" })]));
    expect(results().map((r) => r.textContent)).toEqual([expect.stringContaining("The right one")]);
  });

  it("keeps the last results on screen, marked busy, while the next ones load", async () => {
    await render();
    await type("motion");
    await wait(250);
    await asked[0]!.answer(found([anEvent()]));
    await type("motion sam");
    await wait(250);
    expect(results()).toHaveLength(1);
    expect(document.querySelector("[data-results]")!.getAttribute("aria-busy")).toBe("true");
  });

  it("says when there are more than it lists, and how to narrow them", async () => {
    await render();
    await type("a");
    await wait(250);
    await asked[0]!.answer(found([anEvent()], [], { upcoming: true, past: false }));
    expect(document.body.textContent).toContain("Showing the first 1. Add a word or a date to narrow them.");
  });

  it("names what it looked for when there's nothing, and offers to clear the filters", async () => {
    await render();
    await type("zephyr");
    await wait(250);
    await asked[0]!.answer(found());
    expect(document.body.textContent).toContain("No events match “zephyr”");
    expect(button("Clear filters")).toBeUndefined();
    // Until the next answer comes, it doesn't say that nothing matches the new words.
    await type("hearing");
    await wait(250);
    expect(document.body.textContent).not.toContain("No events match");
    await asked[1]!.answer(found());
    await type("zephyr");
    await wait(250);
    await asked[2]!.answer(found());
    await act(async () => setValue(labelled("From") as HTMLInputElement, "2026-12-01"));
    await asked[3]!.answer(found());
    await click(button("Clear filters")!);
    expect(asked[4]!.search).toEqual({ q: "zephyr", calendar: null, kind: null, from: null, to: null });
  });

  it("offers to try again when the search fails", async () => {
    await render();
    await type("motion");
    await wait(250);
    await asked[0]!.answer(null);
    expect(document.querySelector("[role='alert']")!.textContent).toContain("Couldn't search the calendar");
    await click(button("Try again")!);
    expect(asked[1]!.search.q).toBe("motion");
    await asked[1]!.answer(found([anEvent()]));
    expect(results()).toHaveLength(1);
    expect(document.querySelector("[role='alert']")).toBeNull();
  });
});

describe("what a result says", () => {
  const show = async (event: FoundEvent) => {
    await render();
    await type("x");
    await wait(250);
    await asked[0]!.answer(found([event]));
    return results()[0]!;
  };

  it("a deadline over some days, done, says so in words", async () => {
    const row = await show(anEvent({ kind: "deadline", title: "Reply brief due", allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-18", endDate: "2026-12-19", done: true }));
    expect(row.textContent).toContain("Fri, Dec 18");
    expect(row.textContent).toContain("All day");
    expect(row.textContent).toContain("Done");
    expect(row.getAttribute("href")).toBe(`/calendar?date=2026-12-18&event=${row.dataset.result}`);
  });

  it("an event over several days says both", async () => {
    const row = await show(anEvent({ allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-21", endDate: "2026-12-24" }));
    expect(row.textContent).toContain("Dec 21 – 23");
  });

  it("a timed event over several days says its last day too, and one past midnight its own", async () => {
    const trial = await show(anEvent({ startsAt: "2026-12-14T14:00:00.000Z", endsAt: "2026-12-16T22:00:00.000Z" }));
    expect(trial.textContent).toContain("Dec 14 – 16");
    expect(trial.textContent).toContain("9 AM – 5 PM");
    act(() => root!.unmount());
    host.remove();
    sessionStorage.clear();
    asked.length = 0;
    const late = await show(anEvent({ startsAt: "2026-12-15T03:00:00.000Z", endsAt: "2026-12-15T07:00:00.000Z" }));
    expect(late.textContent).toContain("Mon, Dec 14");
    expect(late.textContent).toContain("10 PM – 2 AM");
  });

  it("a colleague's says whose, and a repeating one how it repeats and opens that time", async () => {
    const at = "2026-12-22T15:00:00.000Z";
    const row = await show(anEvent({ organizer: { id: SAM, name: "Sam Reyes" }, seriesId: anEvent().id, occurrence: at, startsAt: at, endsAt: "2026-12-22T16:00:00.000Z", repeats: "Weekly on Tuesday" }));
    expect(row.textContent).toContain("Sam Reyes");
    expect(row.textContent).toContain("Weekly on Tuesday");
    expect(row.getAttribute("href")).toBe(`/calendar?date=2026-12-22&event=00000000-0000-4000-8000-0000000000e1&at=${encodeURIComponent(at)}`);
  });

  it("an occurrence changed on its own opens as its own event", async () => {
    const row = await show(anEvent({ id: "changed", seriesId: "s1", occurrence: "2026-12-15T15:00:00.000Z" }));
    // Today's date is named too: a tab left open overnight would otherwise open on its old today.
    expect(row.getAttribute("href")).toBe("/calendar?date=2026-12-16&event=changed");
  });
});

describe("the filters", () => {
  it("search with no words, and go together", async () => {
    await render();
    await act(async () => setValue(labelled("From") as HTMLInputElement, "2027-01-01"));
    expect(asked[0]!.search).toEqual({ q: "", calendar: null, kind: null, from: "2027-01-01", to: null });
    await act(async () => setValue(labelled("To") as HTMLInputElement, "2027-01-31"));
    expect(asked[1]!.search).toEqual({ q: "", calendar: null, kind: null, from: "2027-01-01", to: "2027-01-31" });
    await type("motion");
    await wait(250);
    expect(asked[2]!.search).toEqual({ q: "motion", calendar: null, kind: null, from: "2027-01-01", to: "2027-01-31" });
  });

  it("swap a From after To, in the fields too", async () => {
    await render();
    await act(async () => setValue(labelled("To") as HTMLInputElement, "2027-01-01"));
    await act(async () => setValue(labelled("From") as HTMLInputElement, "2027-01-31"));
    expect(asked.at(-1)!.search).toMatchObject({ from: "2027-01-01", to: "2027-01-31" });
    expect([(labelled("From") as HTMLInputElement).value, (labelled("To") as HTMLInputElement).value]).toEqual(["2027-01-01", "2027-01-31"]);
  });

  it("offer each kind, and yours, each colleague's and each matter you added", async () => {
    await render();
    const options = async (name: string) => {
      const trigger = labelled(name);
      await act(async () => {
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        await vi.advanceTimersByTimeAsync(0);
      });
      const listed = [...document.querySelectorAll<HTMLElement>("[role='option']")];
      return listed;
    };
    const kinds = await options("Kind");
    expect(kinds.map((o) => o.textContent)).toEqual(["Any kind", "Meeting", "Hearing", "Deposition", "Deadline", "Consultation", "Out of office"]);
    await press("Escape");
    const whose = await options("Whose");
    expect(whose.map((o) => o.textContent)).toEqual(["Anyone’s", "Mine", "Sam Reyes", "Bellhaven contract dispute"]);
  });
});

describe("the keyboard", () => {
  const three = [anEvent({ id: "r1", title: "One" }), anEvent({ id: "r2", title: "Two" })];
  const searched = async () => {
    await render();
    await type("motion");
    await wait(250);
    await asked[0]!.answer(found(three, [anEvent({ id: "r3", title: "Three" })]));
  };
  const on = () => (document.activeElement as HTMLElement).dataset.result;

  it("goes down from the field through both lists, and back up to it", async () => {
    await searched();
    await press("ArrowDown", field());
    expect(on()).toBe("r1");
    await press("ArrowDown");
    await press("ArrowDown");
    expect(on()).toBe("r3");
    await press("ArrowDown");
    expect(on()).toBe("r3");
    await press("ArrowUp");
    await press("ArrowUp");
    await press("ArrowUp");
    expect(document.activeElement).toBe(field());
  });

  it("comes back to the field with /", async () => {
    await searched();
    await press("ArrowDown", field());
    await press("/");
    expect(document.activeElement).toBe(field());
  });

  it("Esc goes from a result to the field, then clears it, then back to the calendar as it was", async () => {
    sessionStorage.setItem(`spector:calendar:view:${DANA}`, "week:month:2027-01-01");
    await searched();
    await press("ArrowDown", field());
    await press("Escape");
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("motion");
    await press("Escape", field());
    expect(field().value).toBe("");
    expect(results()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
    await press("Escape", field());
    expect(push).toHaveBeenCalledWith("/calendar?view=month&date=2027-01-01");
  });
});

describe("coming back", () => {
  it("has the same search, and the keyboard on the result that was opened", async () => {
    await render();
    await type("motion");
    await wait(250);
    await asked[0]!.answer(found([anEvent({ id: "r1" }), anEvent({ id: "r2" })]));
    results()[1]!.addEventListener("click", (e) => e.preventDefault());
    await click(results()[1]!);

    await again();
    expect(field().value).toBe("motion");
    expect(asked[1]!.search.q).toBe("motion");
    await asked[1]!.answer(found([anEvent({ id: "r1" }), anEvent({ id: "r2" })]));
    await wait(0);
    expect((document.activeElement as HTMLElement).dataset.result).toBe("r2");
    // Once: the next answer leaves the keyboard where it is.
    await type("motions");
    await act(async () => field().focus());
    await wait(250);
    await asked[2]!.answer(found([anEvent({ id: "r1" }), anEvent({ id: "r2" })]));
    expect(document.activeElement).toBe(field());
  });

  it("has the keyboard on that result too when the page was only hidden, and on the field when search is asked for", async () => {
    await render();
    await type("motion");
    await wait(250);
    await asked[0]!.answer(found([anEvent({ id: "r1" }), anEvent({ id: "r2" })]));
    results()[1]!.addEventListener("click", (e) => e.preventDefault());
    await click(results()[1]!);
    await show("hidden");
    (document.activeElement as HTMLElement).blur();
    await show("visible");
    expect((document.activeElement as HTMLElement).dataset.result).toBe("r2");

    await show("hidden");
    typeAhead();
    await show("visible");
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 6]);
  });

  it("isn't there for someone else signed in to the same tab", async () => {
    await render();
    await type("motion");
    await wait(250);
    await again({ viewerId: SAM });
    expect(field().value).toBe("");
    expect(asked).toHaveLength(1);
  });

  it("opens a result on a phone's Schedule", async () => {
    await render({ phone: true });
    await type("motion");
    await wait(250);
    await asked[0]!.answer(found([anEvent({ startsAt: "2026-12-21T15:00:00.000Z", endsAt: "2026-12-21T16:00:00.000Z" })]));
    // A phone's calendar opens on Schedule, so its address names no view.
    expect(results()[0]!.getAttribute("href")).toMatch(/^\/calendar\?date=2026-12-21&event=/);
  });
});
