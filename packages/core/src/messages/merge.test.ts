import { describe, expect, it } from "vitest";
import { mergeMessages } from "./merge";
import type { MessageRow } from "./types";

const row = (id: string, at: string, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  channelId: "c",
  authorId: "sam",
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
const ids = (rows: MessageRow[]) => rows.map((r) => `${r.id}:${r.bodyText}`);

describe("mergeMessages", () => {
  it("keeps a message that arrives twice once, in order by time then id", () => {
    const a = row("a", "2026-12-20T12:00:00Z");
    const b = row("b", "2026-12-20T12:00:00Z");
    const c = row("c", "2026-12-20T11:00:00.000+00:00");
    expect(ids(mergeMessages([a, b], [b, c, a]))).toEqual(["c:c", "a:a", "b:b"]);
  });

  it("replaces the sender's optimistic row with the stored one, whichever arrives first", () => {
    const pending = row("tmp-1", "2026-12-20T12:00:01Z", { clientMsgId: "k1", bodyText: "hi", pending: "sending" });
    const stored = row("m1", "2026-12-20T12:00:00Z", { clientMsgId: "k1", bodyText: "hi" });
    expect(ids(mergeMessages([pending], [stored]))).toEqual(["m1:hi"]);
    // The live insert came before the send returned; the optimistic row arriving after never brings it back.
    expect(ids(mergeMessages([stored], [pending]))).toEqual(["m1:hi"]);
  });

  it("lets an edit replace the text in place, and never lets an older version replace a newer one", () => {
    const first = row("a", "2026-12-20T12:00:00Z", { bodyText: "draft" });
    const edited = row("a", "2026-12-20T12:00:00Z", { bodyText: "final", editedAt: "2026-12-20T12:05:00Z" });
    const next = row("b", "2026-12-20T12:01:00Z");
    expect(ids(mergeMessages([first, next], [edited]))).toEqual(["a:final", "b:b"]);
    expect(ids(mergeMessages([edited, next], [first]))).toEqual(["a:final", "b:b"]);
    const deleted = row("a", "2026-12-20T12:00:00Z", { bodyText: "", deletedAt: "2026-12-20T12:06:00Z" });
    expect(ids(mergeMessages([edited], [deleted]))).toEqual(["a:"]);
  });

  it("goes by when a message last changed, so a late answer never takes back a newer reaction", () => {
    const at = "2026-12-20T12:00:00Z";
    const mine = row("a", at, { changedAt: "2026-12-20T12:01:00.100Z", reactions: [{ emoji: "👍", users: ["me"] }] });
    const both = row("a", at, { changedAt: "2026-12-20T12:01:00.200Z", reactions: [{ emoji: "👍", users: ["me", "sam"] }] });
    expect(mergeMessages([both], [mine])[0]!.reactions).toEqual(both.reactions);
    expect(mergeMessages([mine], [both])[0]!.reactions).toEqual(both.reactions);
  });
});
