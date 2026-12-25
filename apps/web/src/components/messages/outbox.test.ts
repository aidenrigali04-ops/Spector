import { textBody, type MessageRow } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { dropUnsent, keepUnsent, readUnsent } from "./outbox";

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
    keepUnsent("dana", { row: row("a") }, s);
    keepUnsent("dana", { row: row("b") }, s);
    keepUnsent("dana", { row: row("a", "failed"), error: "You're offline." }, s);
    const held = readUnsent("dana", "c1", s);
    expect(held.map((u) => [u.row.clientMsgId, u.row.pending, u.error])).toEqual([
      ["b", "sending", undefined],
      ["a", "failed", "You're offline."],
    ]);
  });

  it("is one person's, in one conversation", () => {
    const s = memory();
    keepUnsent("dana", { row: row("a") }, s);
    expect(readUnsent("priya", "c1", s)).toEqual([]);
    expect(readUnsent("dana", "c2", s)).toEqual([]);
  });

  it("leaves nothing behind once the last message is sent", () => {
    const s = memory();
    keepUnsent("dana", { row: row("a") }, s);
    dropUnsent("dana", "c1", "a", s);
    expect(s.m.size).toBe(0);
  });

  it("ignores what it can't read, and does nothing without storage", () => {
    const s = memory();
    s.setItem("spector-unsent:dana:c1", "{not json");
    expect(readUnsent("dana", "c1", s)).toEqual([]);
    s.setItem("spector-unsent:dana:c1", JSON.stringify([null, { row: { channelId: "c1" } }]));
    expect(readUnsent("dana", "c1", s)).toEqual([]);
    expect(() => keepUnsent("dana", { row: row("a") }, null)).not.toThrow();
  });
});
