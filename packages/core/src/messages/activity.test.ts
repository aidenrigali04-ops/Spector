import { describe, expect, it } from "vitest";
import { activityKey, activityLine, mergeActivity, type ActivityItem, type ActivityKind } from "./activity";
import type { MessageRow } from "./types";

const item = (kind: ActivityKind, id: string, at: string): ActivityItem => ({ kind, at, unread: true, where: "#bellhaven", who: ["sam"], message: { id } as MessageRow });

describe("activity", () => {
  it("is newest first, by when each thing happened", () => {
    const items = [item("reaction", "a", "2026-12-22T15:00:00Z"), item("mention", "b", "2026-12-22T17:00:00Z"), item("reminder", "a", "2026-12-22T16:00:00Z")];
    expect(mergeActivity(items).map(activityKey)).toEqual(["mention:b", "reminder:a", "reaction:a"]);
  });
  it("shows a reply that mentions you once", () => {
    const items = [item("thread", "r", "2026-12-22T15:00:00Z"), item("mention", "r", "2026-12-22T15:00:00Z"), item("thread", "s", "2026-12-22T14:00:00Z")];
    expect(mergeActivity(items).map(activityKey)).toEqual(["mention:r", "thread:s"]);
  });
  it("says what happened, and where", () => {
    const names = new Map([["sam", "Sam Reyes"], ["priya", "Priya Natarajan"], ["dana", "Dana Okafor"]]);
    const line = (over: Partial<ActivityItem>, authorId = "dana") => activityLine({ ...item("mention", "m", "2026-12-22T15:00:00Z"), message: { id: "m", authorId } as MessageRow, ...over }, names, "dana");
    expect(line({})).toBe("Sam Reyes mentioned you in #bellhaven");
    expect(line({ where: "Sam Reyes" })).toBe("Sam Reyes mentioned you in a direct message");
    expect(line({ kind: "thread" })).toBe("Sam Reyes replied to a thread in #bellhaven");
    expect(line({ kind: "reaction", who: ["sam", "priya"], emoji: ["👍", "🎉"] })).toBe("Sam and Priya reacted 👍 🎉 to your message in #bellhaven");
    expect(line({ kind: "reminder", who: [] })).toBe("Reminder: your message in #bellhaven");
    expect(line({ kind: "reminder", who: [] }, "priya")).toBe("Reminder: Priya Natarajan’s message in #bellhaven");
    expect(line({ who: ["gone"] })).toBe("A former member mentioned you in #bellhaven");
    expect(line({ kind: "added" })).toBe("Sam Reyes added you to #bellhaven");
  });
});
