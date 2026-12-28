import { describe, expect, it } from "vitest";
import { groupMessages } from "./group";
import { channelLine } from "./lines";
import type { MessageRow } from "./types";

const names = new Map([
  ["dana", "Dana Whitfield"],
  ["priya", "Priya Shah"],
  ["sam", "Sam Ortiz"],
  ["jo", "Jo Lindqvist"],
  ["ray", "Ray Chen"],
]);
const line = (kind: MessageRow["kind"], author: string | null, by?: string, bodyText = "", extra: Partial<MessageRow> = {}): MessageRow => ({
  id: `${kind}-${author}`,
  channelId: "c",
  authorId: author,
  authorKind: author ? "member" : "system",
  kind,
  body: { type: "doc", content: [], ...(by ? { by } : {}) },
  bodyText,
  clientMsgId: null,
  createdAt: "2026-12-20T15:00:00Z",
  editedAt: null,
  deletedAt: null,
  ...extra,
});
const said = (...rows: MessageRow[]) => {
  const { who, text } = channelLine(rows, names, "dana");
  return who ? `${who} ${text}` : text;
};

describe("channelLine", () => {
  it("says who came and went, and who did it", () => {
    expect(said(line("joined", "priya"))).toBe("Priya Shah joined");
    expect(said(line("joined", "priya", "sam"))).toBe("Priya Shah was added by Sam Ortiz");
    expect(said(line("left", "priya"))).toBe("Priya Shah left");
    expect(said(line("left", "priya", "sam"))).toBe("Priya Shah was removed by Sam Ortiz");
  });

  it("speaks to the person reading", () => {
    expect(said(line("joined", "dana"))).toBe("You joined");
    expect(said(line("joined", "dana", "sam"))).toBe("You were added by Sam Ortiz");
    expect(said(line("joined", "priya", "dana"))).toBe("Priya Shah was added by you");
    expect(said(line("topic", "dana", undefined, "set the topic: Discovery"))).toBe("You set the topic: Discovery");
  });

  it("is one line for several people", () => {
    expect(said(line("joined", "priya"), line("joined", "sam"))).toBe("Priya Shah and Sam Ortiz joined");
    expect(said(line("joined", "priya", "dana"), line("joined", "sam", "dana"))).toBe("Priya Shah and Sam Ortiz were added by you");
    // Some were added and some came by themselves.
    expect(said(line("joined", "priya", "sam"), line("joined", "sam"))).toBe("Priya Shah and Sam Ortiz joined");
    expect(said(line("joined", "priya"), line("joined", "dana"))).toBe("You and Priya Shah joined");
  });

  it("names two of many, with everyone's names behind it", () => {
    const many = channelLine(["priya", "sam", "jo", "ray"].map((p) => line("joined", p)), names, "dana");
    expect(many).toEqual({ who: "Priya Shah, Sam Ortiz and 2 others", text: "joined", everyone: ["Priya Shah", "Sam Ortiz", "Jo Lindqvist", "Ray Chen"] });
    expect(channelLine([line("joined", "priya"), line("joined", "sam"), line("joined", "jo")], names, "dana").everyone).toBeUndefined();
  });

  it("says the rest as the database wrote it", () => {
    expect(said(line("renamed", "sam", undefined, "renamed the channel from #vendors to #vendor-ndas"))).toBe("Sam Ortiz renamed the channel from #vendors to #vendor-ndas");
    expect(said(line("archived", null, undefined, "archived this channel"))).toBe("Spector archived this channel");
    expect(said(line("joined", "gone"))).toBe("A former member joined");
  });

  it("doesn't put Spector before a topic line from before names were kept apart from it", () => {
    expect(said(line("topic", null, undefined, "Dana Whitfield set the topic: Discovery"))).toBe("Dana Whitfield set the topic: Discovery");
  });
});

describe("runs of lines", () => {
  const shape = (rows: MessageRow[]) =>
    groupMessages(rows, { timeZone: "America/New_York", now: new Date("2026-12-21T17:00:00Z") }).map((d) => d.messages.map(({ message, run }) => (run ? run.map((r) => r.authorId).join("+") : message.id)));

  it("holds people who joined one after the other", () => {
    expect(shape([line("joined", "priya"), line("joined", "sam"), line("left", "jo"), line("joined", "ray")])).toEqual([["priya+sam", "left-jo", "joined-ray"]]);
  });

  it("ends at a message, at another kind of line and at the day's end", () => {
    const said = { ...line("message", "priya", undefined, "Hello"), id: "m" };
    expect(shape([line("joined", "priya"), said, line("joined", "sam")])).toEqual([["joined-priya", "m", "joined-sam"]]);
    expect(shape([line("archived", null), { ...line("archived", null), id: "again" }])).toEqual([["archived-null", "again"]]);
    expect(shape([line("joined", "priya"), line("joined", "sam", undefined, "", { createdAt: "2026-12-21T15:00:00Z" })])).toEqual([["joined-priya"], ["joined-sam"]]);
  });
});
