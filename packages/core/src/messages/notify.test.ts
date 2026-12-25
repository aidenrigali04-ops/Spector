import { describe, expect, it } from "vitest";
import { noticeText, notifies, reminderText, type Noticed } from "./notify";

const plain: Noticed = { kind: "open", level: null, muted: false, mentioned: false, reply: false, follows: false };
const mine = { notify: "mentions", threads: true } as const;
const told = (m: Partial<Noticed>, o: Partial<Parameters<typeof notifies>[1]> = {}) => notifies({ ...plain, ...m }, { ...mine, ...o });

describe("notifies", () => {
  it("is about direct messages, mentions and threads they follow, until they choose otherwise", () => {
    expect(told({})).toBe(false);
    expect(told({ kind: "dm" })).toBe(true);
    expect(told({ kind: "group_dm" })).toBe(true);
    expect(told({ mentioned: true })).toBe(true);
    expect(told({ reply: true, follows: true })).toBe(true);
    // A reply that stayed in a thread they don't follow, in a direct message too.
    expect(told({ kind: "dm", reply: true })).toBe(false);
  });

  it("is everything, or nothing at all", () => {
    expect(told({}, { notify: "all" })).toBe(true);
    expect(told({ reply: true }, { notify: "all" })).toBe(false);
    for (const m of [{ kind: "dm" }, { mentioned: true }, { reply: true, follows: true }] as const) expect(told(m, { notify: "nothing" })).toBe(false);
  });

  it("goes by what they chose for a conversation before what they chose for all", () => {
    expect(told({ level: "all" }, { notify: "nothing" })).toBe(true);
    expect(told({ level: "nothing", mentioned: true }, { notify: "all" })).toBe(false);
    // Only mentions, for a direct message, is only mentions.
    expect(told({ kind: "group_dm", level: "mentions" })).toBe(false);
    expect(told({ kind: "group_dm", level: "mentions", mentioned: true })).toBe(true);
  });

  it("leaves out threads for someone who doesn't want them, unless a reply names them", () => {
    expect(told({ reply: true, follows: true }, { threads: false })).toBe(false);
    expect(told({ reply: true, follows: true, mentioned: true }, { threads: false })).toBe(true);
    // One sent to the conversation too is a message there.
    expect(told({ follows: true }, { threads: false, notify: "all" })).toBe(true);
  });

  it("is never about a muted conversation", () => {
    for (const m of [{ mentioned: true }, { kind: "dm" }, { reply: true, follows: true }, { level: "all" }] as const) expect(told({ ...m, muted: true })).toBe(false);
  });
});

describe("noticeText", () => {
  const said = { who: "Sam Reyes", where: "#bellhaven", kind: "client", text: "The lease is back.\nTwo changes.", files: [], mentioned: false, reply: false } as const;

  it("says who wrote, where, and what", () => {
    expect(noticeText({ ...said, files: [] })).toEqual({ title: "Sam Reyes in #bellhaven", body: "The lease is back. Two changes." });
    expect(noticeText({ ...said, files: [], mentioned: true }).title).toBe("Sam Reyes mentioned you in #bellhaven");
    expect(noticeText({ ...said, files: [], reply: true }).title).toBe("Sam Reyes replied in a thread in #bellhaven");
  });

  it("leaves out the place in a direct message, and says when it's a group's", () => {
    expect(noticeText({ ...said, files: [], kind: "dm", where: "Sam Reyes" }).title).toBe("Sam Reyes");
    expect(noticeText({ ...said, files: [], kind: "group_dm", where: "Priya Natarajan, Sam Reyes" }).title).toBe("Sam Reyes in a group message");
    expect(noticeText({ ...said, files: [], kind: "dm", where: "Sam Reyes", reply: true }).title).toBe("Sam Reyes replied in a thread");
    expect(noticeText({ ...said, files: [], kind: "group_dm", where: "x", mentioned: true }).title).toBe("Sam Reyes mentioned you in a group message");
  });

  it("names a file that came without words, and cuts a long message without splitting a character", () => {
    expect(noticeText({ ...said, text: "", files: ["lease.pdf"] }).body).toBe("Sent a file: lease.pdf");
    expect(noticeText({ ...said, text: " ", files: ["lease.pdf", "rider.pdf"] }).body).toBe("Sent 2 files");
    expect(noticeText({ ...said, files: [], text: `${"a".repeat(199)}👍${"b".repeat(50)}` }).body).toBe(`${"a".repeat(199)}👍…`);
  });
});

describe("reminderText", () => {
  it("says whose message it is and where, and of a note to yourself only the note", () => {
    const m = { who: "Sam Reyes", where: "#bellhaven", kind: "client", text: "Can you send the lease?", files: [], note: false } as const;
    expect(reminderText(m)).toEqual({ title: "Reminder: Sam Reyes in #bellhaven", body: "Can you send the lease?" });
    expect(reminderText({ ...m, kind: "dm", where: "Sam Reyes" }).title).toBe("Reminder: Sam Reyes");
    expect(reminderText({ ...m, who: "Dana Okafor", where: "You", kind: "dm", text: "call the clerk", note: true })).toEqual({ title: "Reminder", body: "call the clerk" });
  });
});
