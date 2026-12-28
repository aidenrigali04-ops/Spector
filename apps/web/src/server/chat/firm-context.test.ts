import type { ReadRow, ScopedRead } from "@spector/core";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { namesWritten, readOf, rowLine, scopedLines } = await import("./firm-context");

const row = (value: Record<string, unknown>): ReadRow => ({ source: { kind: "event", id: "e1", href: "/calendar" } as ReadRow["source"], revision: "1", value });
const at = "2026-12-28T22:00:00.000Z";

describe("what the firm's records say, as lines for a chat answer", () => {
  it("says an event with its day and time on the firm's clock, its place and who set it", () => {
    const line = rowLine("calendar", row({ busyOnly: false, kind: "meeting", title: "Call with Tim Reyes", location: "Zoom", organizerName: "Dana Okafor", allDay: false, startsAt: at, endsAt: "2026-12-28T22:30:00.000Z" }), "America/Los_Angeles");
    expect(line).toBe("meeting: Call with Tim Reyes, Mon, Dec 28, 2026, 2:00 PM to Mon, Dec 28, 2026, 2:30 PM, at Zoom, organized by Dana Okafor");
  });

  it("never says a busy block: it names no event", () => {
    expect(rowLine("calendar", row({ busyOnly: true, memberName: "Sam", startsAt: at, endsAt: at }), "UTC")).toBeNull();
  });

  it("says an all-day deadline by its day alone, and that it is done", () => {
    const line = rowLine("calendar", row({ busyOnly: false, kind: "deadline", title: "Answer due", allDay: true, startDate: "2026-12-30", responsibleName: "Sam Reyes", doneAt: at }), "America/New_York");
    expect(line).toBe("deadline: Answer due, Wed, Dec 30, 2026, all day, responsible: Sam Reyes, marked done");
  });

  it("says a task, an agreement, a document and a note", () => {
    expect(rowLine("tasks", row({ title: "File the answer", dueAt: at, assigneeName: "Sam Reyes", completedAt: null }), "UTC")).toBe("File the answer, open, due Mon, Dec 28, 2026, 10:00 PM, assigned to Sam Reyes");
    expect(rowLine("agreements", row({ title: "Engagement letter", status: "out_for_signature" }), "UTC")).toBe("Engagement letter, status out for signature");
    expect(rowLine("docs", row({ title: "Demand letter", ownerName: "Dana Okafor" }), "UTC")).toBe("Demand letter, by Dana Okafor");
    expect(rowLine("activity", row({ kind: "call", title: "Intake", body: "Asked  about\nthe lease." }), "UTC")).toBe("call: Intake, Asked about the lease.");
  });

  it("gives one line per section that has rows, named for the client or matter, and says when there is more", () => {
    const rows = Array.from({ length: 9 }, (_, i) => row({ title: `Doc ${i + 1}` }));
    const read: ScopedRead = {
      status: "ok",
      scope: { kind: "matter", clientId: "c", matterId: "m" },
      sections: {
        docs: { status: "ok", rows, nextCursor: null, truncated: false, retrievedAt: at },
        tasks: { status: "empty", retrievedAt: at },
        agreements: { status: "unavailable", reason: "failed", retrievedAt: at },
      },
      gaps: [],
      retrievedAt: at,
    };
    const lines = scopedLines(read, "Matter 2026-0001 Bellhaven contract dispute", "UTC");
    expect(lines).toHaveLength(1);
    expect(lines[0]!.name).toBe("Matter 2026-0001 Bellhaven contract dispute, documents");
    expect(lines[0]!.is).toBe("Doc 1; Doc 2; Doc 3; Doc 4; Doc 5; Doc 6; Doc 7; Doc 8; and more not listed here");
    expect(scopedLines({ status: "not_found" }, "x", "UTC")).toEqual([]);
  });

  it("names what a read's lines are of: a matter read's matter, a client read's client and the matters it lists", () => {
    const base = { status: "ok" as const, gaps: [], retrievedAt: at };
    expect(readOf({ ...base, scope: { kind: "matter", clientId: "c", matterId: "m" }, sections: {} })).toEqual([{ kind: "matter", id: "m" }]);
    const listed = [row({ name: "One" }), row({ name: "Two" })].map((r, i) => ({ ...r, source: { kind: "matter" as const, id: `m${i + 1}`, href: null } }));
    expect(
      readOf({ ...base, scope: { kind: "client", clientId: "c", matterId: null }, sections: { matter: { status: "ok", rows: listed, nextCursor: null, truncated: false, retrievedAt: at } } }),
    ).toEqual([
      { kind: "client", id: "c" },
      { kind: "matter", id: "m1" },
      { kind: "matter", id: "m2" },
    ]);
  });

  it("finds the names written out in a question, and not the words that only start it", () => {
    expect(namesWritten("Reschedule my meeting with Tim Reyes about Bellhaven Marine")).toEqual(["Bellhaven Marine", "Tim Reyes"]);
    expect(namesWritten("What is on my calendar Friday?")).toEqual([]);
    expect(namesWritten("when is the hearing for Ridgeway?")).toEqual(["Ridgeway"]);
  });
});
