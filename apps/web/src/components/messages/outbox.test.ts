import { textBody, type MessageRow } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { dropUnsent, failUnsent, keepUnsent, readUnsent, settleUnsent } from "./outbox";

function memory() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const row = (clientMsgId: string, pending: "sending" | "failed" = "sending", channelId = "c1"): MessageRow => ({
  id: `pending-${clientMsgId}`,
  channelId,
  authorId: "dana",
  authorKind: "member",
  kind: "message",
  body: textBody("hello"),
  bodyText: "hello",
  clientMsgId,
  createdAt: "2026-12-24T12:00:00.000Z",
  editedAt: null,
  deletedAt: null,
  pending,
});

describe("unsent messages", () => {
  it("keeps one copy of each message, with its latest state", () => {
    const s = memory();
    keepUnsent("dana", row("a"), s);
    keepUnsent("dana", row("b"), s);
    failUnsent("dana", row("a"), "You're offline.", s);
    const held = readUnsent("dana", "c1", s);
    expect(held.map((u) => [u.row.clientMsgId, u.row.pending, u.error])).toEqual([
      ["a", "failed", "You're offline."],
      ["b", "sending", undefined],
    ]);
    keepUnsent("dana", row("a"), s);
    expect(readUnsent("dana", "c1", s).map((u) => [u.row.clientMsgId, u.row.pending, u.error])).toEqual([
      ["b", "sending", undefined],
      ["a", "sending", undefined],
    ]);
  });

  it("doesn't bring a message back when its send fails after it was let go", () => {
    const s = memory();
    keepUnsent("dana", row("a"), s);
    s.m.clear(); // signing out empties the tab's storage
    failUnsent("dana", row("a"), "You're offline.", s);
    expect(s.m.size).toBe(0);
  });

  it("lets go of what the server turns out to have", () => {
    const s = memory();
    for (const id of ["a", "b", "c"]) keepUnsent("dana", row(id), s);
    failUnsent("dana", row("a"), "You're offline.", s);
    settleUnsent(
      "dana",
      "c1",
      [
        { ...row("a"), id: "stored-a", pending: undefined },
        row("b"),
        { ...row("c"), id: "stored-c", authorId: "priya", pending: undefined },
      ],
      s,
    );
    // Dana's stored "a" goes; "b" is still on its way; another person's "c" says nothing about Dana's.
    expect(readUnsent("dana", "c1", s).map((u) => u.row.clientMsgId)).toEqual(["b", "c"]);
  });

  it("is one person's, in one conversation", () => {
    const s = memory();
    keepUnsent("dana", row("a"), s);
    expect(readUnsent("priya", "c1", s)).toEqual([]);
    expect(readUnsent("dana", "c2", s)).toEqual([]);
  });

  it("leaves nothing behind once the last message is sent", () => {
    const s = memory();
    keepUnsent("dana", row("a"), s);
    dropUnsent("dana", "c1", "a", s);
    expect(s.m.size).toBe(0);
  });

  it("ignores what it can't read, and does nothing without storage", () => {
    const s = memory();
    s.setItem("spector-unsent:dana:c1", "{not json");
    expect(readUnsent("dana", "c1", s)).toEqual([]);
    s.setItem("spector-unsent:dana:c1", JSON.stringify([null, { row: { channelId: "c1" } }]));
    expect(readUnsent("dana", "c1", s)).toEqual([]);
    expect(() => keepUnsent("dana", row("a"), null)).not.toThrow();
  });
});
