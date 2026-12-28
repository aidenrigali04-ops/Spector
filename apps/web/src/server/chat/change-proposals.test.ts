import type { StructuredModel } from "@spector/brain";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const searchEvents = vi.fn();
vi.mock("@/server/calendar/search", () => ({ searchEvents: (...a: unknown[]) => searchEvents(...a) }));
const { asksToMove, findingWords, moveOf, movableEvents, proposedChanges } = await import("./change-proposals");

const ID = "11111111-1111-4111-8111-111111111111";
const event = (over: Record<string, unknown> = {}) => ({
  id: ID,
  kind: "meeting",
  title: "Call with Tim Reyes",
  allDay: false,
  startsAt: "2026-12-29T19:00:00.000Z",
  endsAt: "2026-12-29T19:30:00.000Z",
  startDate: null,
  endDate: null,
  location: null,
  client: null,
  matter: null,
  organizer: { id: "o", name: "Dana" },
  seriesId: null,
  occurrence: null,
  repeats: null,
  done: false,
  private: false,
  review: null,
  ...over,
});
const found = (upcoming: unknown[]) => ({ upcoming, past: [], more: { upcoming: false, past: false } });
const model = (moves: unknown[], calls = { n: 0 }): StructuredModel =>
  ({ generate: async () => (calls.n++, { data: { moves } }) }) as unknown as StructuredModel;
const NOW = new Date("2026-12-28T15:00:00Z");

beforeEach(() => {
  searchEvents.mockReset();
});

describe("a change asked for in chat", () => {
  it("knows a question that asks for a move from one that does not", () => {
    for (const q of ["reschedule my meeting with tim", "Move the Bellhaven call to Friday", "push lunch to 2", "can we postpone the deposition prep", "change the time of my call"]) expect(asksToMove(q)).toBe(true);
    for (const q of ["what is on my calendar", "summarize the removal statute", "who is Tim Reyes?"]) expect(asksToMove(q)).toBe(false);
  });

  it("looks events up by the words that could name one", () => {
    expect(findingWords("Reschedule my meeting with Tim to Friday at 3pm")).toEqual(["tim"]);
    expect(findingWords("move the Bellhaven lunch to next week")).toEqual(["bellhaven", "lunch"]);
  });

  it("offers only a timed, one-off event that is not a deadline, the ones its words find first", async () => {
    searchEvents.mockImplementation(async (s: { q: string; calendar: string | null }) =>
      s.q === "tim"
        ? found([event(), event({ id: "2", kind: "deadline" }), event({ id: "3", allDay: true, startsAt: null, endsAt: null }), event({ id: "4", seriesId: "s" }), event({ id: "5", repeats: "Weekly" })])
        : found([event(), event({ id: "6", title: "Lunch" })]),
    );
    const got = await movableEvents("move my call with tim");
    expect(got.map((g) => [g.event.id, g.found])).toEqual([[ID, 'matches "tim"'], ["6", "on your calendar"]]);
    expect(searchEvents).toHaveBeenLastCalledWith(expect.objectContaining({ calendar: "me", q: "" }));
  });

  it("turns a day and time on the firm's clocks into instants, keeping the event's length", () => {
    const e = event() as Parameters<typeof moveOf>[0];
    expect(moveOf(e, { date: "2027-01-01", time: "15:00", endTime: null }, "America/New_York")).toEqual({
      kind: "move_event",
      eventId: ID,
      title: "Call with Tim Reyes",
      from: { startsAt: "2026-12-29T19:00:00.000Z", endsAt: "2026-12-29T19:30:00.000Z" },
      to: { startsAt: "2027-01-01T20:00:00.000Z", endsAt: "2027-01-01T20:30:00.000Z" },
    });
    expect(moveOf(e, { date: "2027-01-01", time: "15:00", endTime: "16:15" }, "America/New_York")?.to.endsAt).toBe("2027-01-01T21:15:00.000Z");
    // The same time as now is no change.
    expect(moveOf(e, { date: "2026-12-29", time: "14:00", endTime: null }, "America/New_York")).toBeNull();
  });

  it("proposes the move the model names, of an event that was found", async () => {
    searchEvents.mockResolvedValue(found([event()]));
    const got = await proposedChanges("reschedule my call with tim to friday at 3", "America/New_York", model([{ id: ID, date: "2027-01-01", time: "15:00", endTime: "" }]), NOW);
    expect(got).toHaveLength(1);
    expect(got[0]!.to.startsAt).toBe("2027-01-01T20:00:00.000Z");
  });

  it("looks nothing up and calls no model unless a move is asked for, and calls no model when no event is found", async () => {
    const calls = { n: 0 };
    expect(await proposedChanges("what is on my calendar", null, model([], calls), NOW)).toEqual([]);
    expect(searchEvents).not.toHaveBeenCalled();
    searchEvents.mockResolvedValue(found([]));
    expect(await proposedChanges("move my call with tim", null, model([], calls), NOW)).toEqual([]);
    expect(calls.n).toBe(0);
  });

  it("proposes nothing when the search or the model fails", async () => {
    searchEvents.mockRejectedValue(new Error("down"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await proposedChanges("move my call with tim", null, model([]), NOW)).toEqual([]);
    searchEvents.mockResolvedValue(found([event()]));
    const failing = { generate: async () => Promise.reject(new Error("model")) } as unknown as StructuredModel;
    expect(await proposedChanges("move my call with tim", null, failing, NOW)).toEqual([]);
    quiet.mockRestore();
  });
});
