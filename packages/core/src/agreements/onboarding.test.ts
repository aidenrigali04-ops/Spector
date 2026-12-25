import { describe, expect, it } from "vitest";
import { checklistKey, keyedItems } from "./onboarding";

/** What the database takes as a key (private.onboarding_items_valid). */
const VALID = /^[a-z0-9][a-z0-9-]{0,59}$/;

describe("a checklist step's key", () => {
  it("is made from its title", () => {
    expect(checklistKey("Send the litigation hold", new Set())).toBe("send-the-litigation-hold");
    expect(checklistKey("  Kickoff call: Zoë & team! ", new Set())).toBe("kickoff-call-zoe-team");
  });

  it("is always one the database takes, whatever the title", () => {
    for (const title of ["", "…", "日本", "x".repeat(200), "a ".repeat(100), "Conflicts", "Stage", "Staff meeting", "Engagement follow-up"]) {
      const key = checklistKey(title, new Set());
      expect(key).toMatch(VALID);
      expect(["conflicts", "stage", "engagement-follow-up"]).not.toContain(key);
      expect(key.startsWith("staff-")).toBe(false);
    }
  });

  it("is numbered when it's taken", () => {
    expect(checklistKey("Open the file", new Set(["open-the-file", "open-the-file-2"]))).toBe("open-the-file-3");
  });

  it("stays the same when the title changes, and never repeats", () => {
    const items = keyedItems([
      { key: null, title: "Open the file", owner: "intake", due_days: 1 },
      { key: "open-the-file", title: " Open the client's file ", owner: "intake", due_days: 1 },
      { key: null, title: "Open the file", owner: "lead", due_days: null },
    ]);
    expect(items.map((i) => i.key)).toEqual(["open-the-file-2", "open-the-file", "open-the-file-3"]);
    expect(items[1]!.title).toBe("Open the client's file");
  });
});
