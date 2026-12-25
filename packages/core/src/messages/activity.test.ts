import { describe, expect, it } from "vitest";
import { activityKey, mergeActivity, type ActivityItem, type ActivityKind } from "./activity";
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
});
