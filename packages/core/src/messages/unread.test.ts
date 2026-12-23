import { describe, expect, it } from "vitest";
import type { MessageRow } from "./types";
import { newLinePosition, unreadCount } from "./unread";

const row = (id: string, author: string, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  channelId: "c",
  authorId: author,
  authorKind: "member",
  kind: "message",
  body: { type: "doc", content: [] },
  bodyText: id,
  clientMsgId: null,
  createdAt: "2026-12-20T12:00:00Z",
  editedAt: null,
  deletedAt: null,
  ...extra,
});

describe("newLinePosition and unreadCount", () => {
  const rows = [row("a", "sam"), row("b", "me"), row("c", "sam", { deletedAt: "2026-12-20T12:01:00Z" }), row("d", "priya"), row("e", "sam")];

  it("puts the New line above the first unread message someone else wrote, skipping deleted ones", () => {
    expect(newLinePosition(rows, "a", "me")).toBe("d");
    expect(unreadCount(rows, "a", "me")).toBe(2);
  });

  it("finds nothing when all is read, and counts all others' messages with no marker", () => {
    expect(newLinePosition(rows, "e", "me")).toBeNull();
    expect(unreadCount(rows, null, "me")).toBe(3);
  });

  it("never counts the viewer's own messages", () => {
    expect(unreadCount([row("a", "me"), row("b", "me")], null, "me")).toBe(0);
  });
});
