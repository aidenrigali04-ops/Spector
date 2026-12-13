import { describe, expect, it } from "vitest";
import { groupRecent, recentRows, type RecentChat } from "./rail-recent";

const NOW = new Date(2026, 11, 8, 15, 0);
const chat = (id: string, at: Date, extra: Partial<RecentChat> = {}): RecentChat => ({ id, title: id, updatedAt: at.toISOString(), ...extra });

describe("Recent's groups", () => {
  it("lists Pinned, Shared with me, Today, Previous 7 days and Older, leaving empty groups out", () => {
    const rows = recentRows(
      [],
      [
        chat("today", new Date(2026, 11, 8, 9)),
        chat("pinned-old", new Date(2026, 0, 1), { pinned: true }),
        chat("shared", new Date(2026, 11, 8, 10), { owned: false, sharedBy: "Sam" }),
        chat("week", new Date(2026, 11, 4)),
        chat("old", new Date(2026, 10, 1)),
      ],
    );
    const groups = groupRecent(rows, NOW).map((g) => [g.label, g.rows.map((r) => (r.kind === "chat" ? r.chat.id : ""))]);
    expect(groups).toEqual([
      ["Pinned", ["pinned-old"]],
      ["Shared with me", ["shared"]],
      ["Today", ["today"]],
      ["Previous 7 days", ["week"]],
      ["Older", ["old"]],
    ]);
  });

  it("keeps a pinned chat however old it is", () => {
    const many = Array.from({ length: 10 }, (_, i) => chat(`c${i}`, new Date(2026, 11, 8, 12, i)));
    const rows = recentRows([], [...many, chat("pinned", new Date(2025, 0, 1), { pinned: true })], 8);
    expect(rows[0]).toMatchObject({ kind: "chat", chat: { id: "pinned" } });
  });
});
