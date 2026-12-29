import { describe, expect, it } from "vitest";
import { firstUnreadReply, inConversation, inThread, isAfter, lastReplyLabel, peopleLine, repliesLabel, threadIn } from "./threads";
import type { MessageRow } from "./types";

const row = (id: string, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  channelId: "c",
  authorId: "sam",
  authorKind: "member",
  kind: "message",
  body: { type: "doc", content: [] },
  bodyText: id,
  clientMsgId: null,
  createdAt: "2026-12-22T15:00:00.000000+00:00",
  editedAt: null,
  deletedAt: null,
  ...extra,
});
const NY = "America/New_York";
const now = new Date("2026-12-22T17:00:00Z");

describe("which messages a list shows", () => {
  it("a conversation leaves out replies kept to their thread", () => {
    expect(inConversation(row("a"))).toBe(true);
    expect(inConversation(row("b", { threadParentId: "a" }))).toBe(false);
    expect(inConversation(row("b", { threadParentId: "a", alsoInChannel: true }))).toBe(true);
  });
  it("a thread is its first message and its replies", () => {
    expect([row("a"), row("b", { threadParentId: "a" }), row("c", { threadParentId: "x" })].map((m) => inThread(m, "a"))).toEqual([true, true, false]);
  });
});

describe("a thread's line", () => {
  it("counts the replies and says when the last one came", () => {
    expect([repliesLabel(1), repliesLabel(3)]).toEqual(["1 reply", "3 replies"]);
    expect(lastReplyLabel("2026-12-22T16:55:00Z", now, NY)).toBe("Last reply 5 minutes ago");
    expect(lastReplyLabel("2026-12-21T16:55:00Z", now, NY)).toBe("Last reply yesterday");
    expect(lastReplyLabel("2026-12-04T16:55:00Z", now, NY)).toBe("Last reply on Dec 4");
  });
  it("says where it is", () => {
    expect(["#bellhaven", "Sam Reyes", "Dana Okafor (you)", "You"].map(threadIn)).toEqual(["Thread in #bellhaven", "Thread with Sam Reyes", "Thread with yourself", "Thread with yourself"]);
  });
  it("names who is in it, you first", () => {
    const names = new Map([["dana", "Dana Okafor"], ["sam", "Sam Reyes"], ["priya", "Priya Natarajan"], ["lee", "Lee Park"], ["ana", "Ana Ruiz"]]);
    expect(peopleLine(["dana"], names, "dana")).toBe("You");
    expect(peopleLine(["sam", "dana", "sam"], names, "dana")).toBe("You and Sam");
    expect(peopleLine(["sam", "priya", "gone"], names, "dana")).toBe("Sam, Priya and a former member");
    expect(peopleLine(["sam", "priya", "lee", "ana", "dana"], names, "dana")).toBe("You, Sam, Priya and 2 others");
  });
});

describe("a thread's New line", () => {
  const replies = [
    row("r1", { createdAt: "2026-12-22T15:00:00.000100+00:00" }),
    row("r2", { createdAt: "2026-12-22T15:00:00.000200+00:00", authorId: "dana" }),
    row("r3", { createdAt: "2026-12-22T15:00:00.000300+00:00", deletedAt: "2026-12-22T15:01:00Z" }),
    row("r4", { createdAt: "2026-12-22T15:00:00.000400+00:00" }),
  ];
  it("is above the first reply after the place you'd read to: your own too, which you marked unread, and not a deleted one", () => {
    expect(firstUnreadReply(replies, "2026-12-22T14:00:00+00:00")).toBe("r1");
    expect(firstUnreadReply(replies, "2026-12-22T15:00:00.0001+00:00")).toBe("r2");
    expect(firstUnreadReply(replies, "2026-12-22T15:00:00.0002+00:00")).toBe("r4");
    expect(firstUnreadReply(replies, "2026-12-22T15:00:00.0004+00:00")).toBeNull();
  });
  it("isn't there for someone who doesn't follow the thread", () => expect(firstUnreadReply(replies, null)).toBeNull());
  it("tells times apart by the microsecond", () => {
    expect(isAfter("2026-12-22T15:00:00.000400+00:00", "2026-12-22T15:00:00.0003+00:00")).toBe(true);
    expect(isAfter("2026-12-22T15:00:00.0003+00:00", "2026-12-22T15:00:00.000300+00:00")).toBe(false);
    expect(isAfter("2026-12-22T15:00:00+00:00", "2026-12-22T15:00:00.000001+00:00")).toBe(false);
    expect(isAfter("2026-12-22T15:00:01+00:00", "2026-12-22T15:00:00.9+00:00")).toBe(true);
  });
});
