import { describe, expect, it } from "vitest";
import type { MessageRow } from "./types";
import { isNewsTo } from "./unread";

const row = (id: string, authorId: string | null, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  channelId: "c",
  authorId,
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

describe("isNewsTo", () => {
  it("is what someone else wrote that stands, and never your own, a deleted one or the channel's own lines", () => {
    const rows = [
      row("theirs", "sam"),
      row("mine", "me"),
      row("deleted", "sam", { deletedAt: "2026-12-20T12:01:00Z" }),
      row("joined", "sam", { kind: "joined" }),
      row("someone who left", null),
      row("sending", "sam", { pending: "sending" }),
    ];
    expect(rows.filter(isNewsTo("me")).map((r) => r.id)).toEqual(["theirs", "someone who left"]);
  });
});
