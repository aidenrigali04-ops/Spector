import { describe, expect, it } from "vitest";
import { commandsFor, readCommand } from "./commands";
import type { MentionPick } from "./types";

const NY = "America/New_York";
// Tuesday, December 22, 2026, 4:10 PM in New York.
const now = new Date("2026-12-22T21:10:00Z");
const priya: MentionPick = { id: "p", label: "Priya Shah" };
const sam: MentionPick = { id: "s", label: "Sam Ortiz" };
const read = (text: string, mentions: MentionPick[] = [], direct = false) => readCommand({ text, mentions }, direct, now, NY);

describe("readCommand", () => {
  it("knows only its own words: a signature, a path or a list of options is a message", () => {
    for (const text of ["/s/ Jane Doe", "/s/", "Hello /leave", "/remindme tomorrow", "/reminders", "/shrug", "/", "and/or", ""]) expect(read(text)).toBeNull();
    expect(read("/Leave")).toEqual({ does: "leave" });
    expect(read("  /mute ")).toEqual({ does: "mute" });
  });

  it("puts no record that was picked into a topic or a status, where everyone would read its name", () => {
    const ridge: MentionPick = { id: "r", kind: "matter", label: "Ridgeway review" };
    expect(read("/topic Files for @Ridgeway review", [ridge])).toEqual({ does: "explain", why: "Take “@Ridgeway review” out. Everyone in the channel would read its name in the topic." });
    expect(read("/status 🏛️ In court on @Ridgeway review", [ridge])).toEqual({ does: "explain", why: "Take “@Ridgeway review” out. The whole firm would read its name in your status." });
    // One that was picked and taken out again is no matter, and nor is a colleague.
    expect(read("/topic Discovery", [ridge])).toEqual({ does: "topic", topic: "Discovery" });
    expect(read("/topic Ask @Priya Shah", [priya])).toEqual({ does: "topic", topic: "Ask @Priya Shah" });
  });

  it("reminds, however it's put", () => {
    const at = "2026-12-23T14:00:00.000Z";
    for (const text of ["/remind me to call the clerk tomorrow at 9", "/remind me tomorrow at 9 to call the clerk", "/remind call the clerk tomorrow at 9am", "/remind to call the clerk tomorrow"]) expect(read(text)).toEqual({ does: "remind", text: "call the clerk", at });
    expect(read("/remind me about the Bellhaven lease in 20 minutes")).toEqual({ does: "remind", text: "the Bellhaven lease", at: "2026-12-22T21:30:00.000Z" });
  });

  it("says what a reminder needs", () => {
    expect(read("/remind me to call the clerk")).toEqual({ does: "explain", why: "Say when, like “tomorrow at 9” or “in 20 minutes”." });
    expect(read("/remind")).toMatchObject({ does: "explain", why: expect.stringContaining("/remind me to call the clerk tomorrow at 9") });
    expect(read("/remind me tomorrow")).toEqual({ does: "explain", why: "Say what to remind you of." });
    expect(read("/remind me to call Sam today at 9am")).toEqual({ does: "explain", why: "That time has passed. Choose a later one." });
    expect(read("/remind me to call the clerk every Monday at 9")).toEqual({ does: "explain", why: expect.stringContaining("Say one exact time") });
    expect(read("/remind @Priya Shah to call tomorrow", [priya])).toMatchObject({ does: "explain", why: expect.stringContaining("only for you") });
    expect(read("/remind #vendors to call tomorrow")).toMatchObject({ does: "explain", why: expect.stringContaining("only for you") });
  });

  it("doesn't do in the middle of a sentence what it does alone", () => {
    expect(read("/leave it as is")).toEqual({ does: "explain", why: "Nothing goes after “/leave”. It takes you out of this channel." });
    expect(read("/mute for an hour")).toMatchObject({ does: "explain", why: expect.stringContaining("until you unmute it") });
    expect(read("/dnd every day at 9")).toMatchObject({ does: "explain" });
  });

  it("sets a topic, or opens it", () => {
    expect(read("/topic Discovery closes March 1")).toEqual({ does: "topic", topic: "Discovery closes March 1" });
    expect(read("/topic")).toEqual({ does: "open", what: "topic" });
  });

  it("invites the people picked with @", () => {
    expect(read("/invite @Priya Shah @Sam Ortiz", [priya, sam])).toEqual({ does: "invite", people: ["p", "s"] });
    // Picked, then taken out of the text again.
    expect(read("/invite @Sam Ortiz", [priya, sam])).toEqual({ does: "invite", people: ["s"] });
    expect(read("/invite")).toEqual({ does: "open", what: "invite" });
    expect(read("/invite priya")).toMatchObject({ does: "explain", why: expect.stringContaining("@") });
  });

  it("sets a status, a usual one with its emoji and for as long as it lasts", () => {
    expect(read("/status 🌴 Back on the 4th")).toEqual({ does: "status", emoji: "🌴", text: "Back on the 4th", clearsAt: null });
    expect(read("/status in court")).toEqual({ does: "status", emoji: "🏛️", text: "In court", clearsAt: "2026-12-23T01:10:00.000Z" });
    expect(read("/status Reading the record")).toEqual({ does: "status", emoji: "", text: "Reading the record", clearsAt: null });
    expect(read("/status clear")).toEqual({ does: "status", emoji: "", text: "", clearsAt: null });
    expect(read("/status")).toEqual({ does: "open", what: "status" });
  });

  it("pauses for a while or until a time, and stops pausing", () => {
    const hour = "2026-12-22T22:10:00.000Z";
    for (const text of ["/dnd 1 hour", "/dnd for an hour", "/dnd for 60 min"]) expect(read(text)).toEqual({ does: "pause", until: hour });
    expect(read("/dnd until 5pm")).toEqual({ does: "pause", until: "2026-12-22T22:00:00.000Z" });
    expect(read("/dnd until tomorrow")).toEqual({ does: "pause", until: "2026-12-23T14:00:00.000Z" });
    expect(read("/dnd off")).toEqual({ does: "pause", until: null });
    expect(read("/dnd")).toEqual({ does: "open", what: "pause" });
    expect(read("/dnd please")).toMatchObject({ does: "explain", why: expect.stringContaining("/dnd 1 hour") });
  });

  it("says which are for channels, in a direct message", () => {
    for (const name of ["topic", "invite", "leave"]) expect(read(`/${name} x`, [], true)).toEqual({ does: "explain", why: `“/${name}” is for channels.` });
    expect(read("/mute", [], true)).toEqual({ does: "mute" });
  });
});

describe("commandsFor", () => {
  it("offers what fits what's typed, and only channel commands in a channel", () => {
    expect(commandsFor("", false).map((c) => c.name)).toEqual(["remind", "topic", "invite", "leave", "mute", "status", "dnd"]);
    expect(commandsFor("", true).map((c) => c.name)).toEqual(["remind", "mute", "status", "dnd"]);
    expect(commandsFor("m", false).map((c) => c.name)).toEqual(["mute"]);
    // Typed whole: Enter runs it instead of completing it.
    expect(commandsFor("mute", false)).toEqual([]);
  });
});
