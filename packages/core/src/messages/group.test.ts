import { describe, expect, it } from "vitest";
import { groupMessages } from "./group";
import type { MessageRow } from "./types";

const NY = "America/New_York";
const row = (id: string, at: string, author = "sam", extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  channelId: "c",
  authorId: author,
  authorKind: "member",
  kind: "message",
  body: { type: "doc", content: [] },
  bodyText: id,
  clientMsgId: null,
  createdAt: at,
  editedAt: null,
  deletedAt: null,
  ...extra,
});
const shape = (days: ReturnType<typeof groupMessages>) => days.flatMap((d) => [`| ${d.label}`, ...d.messages.map((m) => `${m.message.id}${m.startsGroup ? "*" : ""}`)]);

describe("groupMessages", () => {
  const now = new Date("2026-12-20T17:00:00Z");

  it("puts 11:30 pm New York time under that day's divider", () => {
    expect(shape(groupMessages([row("a", "2026-12-08T04:30:00Z")], { timeZone: NY, now }))).toEqual(["| Monday, December 7th", "a*"]);
  });

  it("groups one author within five minutes, and breaks on a gap, another author, a system line or a new day", () => {
    const rows = [
      row("a", "2026-12-18T15:00:00Z"),
      row("b", "2026-12-18T15:05:00Z"),
      row("c", "2026-12-18T15:11:00Z"),
      row("d", "2026-12-18T15:12:00Z", "dana"),
      row("e", "2026-12-18T15:13:00Z", null as never, { authorId: null, authorKind: "system", kind: "archived" }),
      row("f", "2026-12-18T15:14:00Z", "dana"),
      row("g", "2026-12-20T14:00:00Z", "dana"),
    ];
    expect(shape(groupMessages(rows, { timeZone: NY, now }))).toEqual(["| Friday, December 18th", "a*", "b", "c*", "d*", "e*", "f*", "| Today", "g*"]);
  });

  it("breaks on either side of a reply that was sent to the conversation too", () => {
    const rows = [row("a", "2026-12-20T15:00:00Z"), row("b", "2026-12-20T15:01:00Z", "sam", { threadParentId: "x", alsoInChannel: true }), row("c", "2026-12-20T15:02:00Z"), row("d", "2026-12-20T15:03:00Z")];
    expect(shape(groupMessages(rows, { timeZone: NY, now })).slice(1)).toEqual(["a*", "b*", "c*", "d"]);
  });

  it("labels yesterday", () => {
    expect(shape(groupMessages([row("a", "2026-12-19T17:00:00Z")], { timeZone: NY, now }))[0]).toBe("| Yesterday");
  });
});
