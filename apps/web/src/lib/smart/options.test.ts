import { describe, expect, it } from "vitest";
import { chipOf } from "./chips";
import { buildNames, type NameEntry } from "./names";
import { ATTACH_KEY, guessWant, listOptions, listTitle, usualTimes, type ListReading } from "./options";
import { chipFor } from "./recognize";

const ENTRIES: NameEntry[] = [
  { kind: "person", id: "dana", name: "Dana Okafor", detail: "Owner", member: true, you: true },
  { kind: "person", id: "sam", name: "Sam Reyes", detail: "Attorney", member: true },
  { kind: "person", id: "aiden", name: "Aiden Rigali", detail: "Primary contact · Bellhaven", clientId: "bell" },
  { kind: "client", id: "ridge", name: "Ridgeway Holdings LLC", detail: null },
  { kind: "client", id: "bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "matter", id: "m1", name: "Bellhaven contract dispute", detail: "2026-0001 · Bellhaven Marine Supply Inc.", number: "2026-0001", clientId: "bell" },
  { kind: "document", id: "letter", name: "Demand letter to Coastline Freight", detail: "Bellhaven contract dispute", clientId: "bell", matterId: "m1" },
  { kind: "document", id: "lease", name: "Lease amendment: Pier 4 warehouse", detail: "Bellhaven lease renewal", clientId: "bell" },
];
const NAMES = buildNames(ENTRIES);
const list = (over: Partial<ListReading> = {}) =>
  listOptions({ want: null, query: "", names: NAMES, found: [], taken: [], chats: [{ id: "c1", title: "Coastline demand", note: "Dec 8" }], now: { date: "2026-12-23", time: "10:00" }, times: [], about: {}, apps: true, ...over });
const labels = (over?: Partial<ListReading>) => list(over).map((o) => o.label);

describe("what an @ offers", () => {
  it("shows a little of everything, and never the person typing first", () => {
    expect(labels()).toEqual(["Sam Reyes", "Aiden Rigali", "Demand letter to Coastline Freight", "Lease amendment: Pier 4 warehouse", "Bellhaven contract dispute", "Ridgeway Holdings LLC", "Coastline demand"]);
    expect(listTitle(null, "")).toBe("Add to your message");
  });

  it("shows only what the sentence is waiting for", () => {
    expect(labels({ want: "who" })).toEqual(["Sam Reyes", "Aiden Rigali", "Dana Okafor", "Ridgeway Holdings LLC", "Bellhaven Marine Supply Inc."]);
    expect(listTitle("who", "")).toBe("Who?");
    expect(list({ want: "file" }).map((o) => [o.key, o.note])).toEqual([["document:letter", "Bellhaven contract dispute"], ["document:lease", "Bellhaven lease renewal"], [ATTACH_KEY, "From this computer"]]);
    expect(list({ want: "app" })[0]).toMatchObject({ label: "Gmail", note: "Coming soon", chip: { kind: "app", id: "gmail" } });
    expect(list({ want: "time", times: [{ date: "2026-12-25", time: "10:00", note: "You're both free" }] })).toMatchObject([{ label: "Fri, Dec 25, 10 AM", note: "You're both free" }]);
  });

  it("puts what the chat is about first, and leaves out what is named already", () => {
    expect(labels({ want: "client", about: { clientId: "bell" } })[0]).toBe("Bellhaven Marine Supply Inc.");
    expect(labels({ want: "who", taken: [chipFor(ENTRIES[1]!)] })).not.toContain("Sam Reyes");
  });

  it("finds anything by the letters typed, what's wanted first", () => {
    expect(listTitle("who", "be")).toBe("Matches");
    expect(labels({ query: "be" })).toEqual(["Bellhaven Marine Supply Inc.", "Bellhaven contract dispute"]);
    expect(labels({ query: "coast" })).toEqual(["Coastline demand", "Demand letter to Coastline Freight"]);
    expect(labels({ query: "co", want: "file" })[0]).toBe("Demand letter to Coastline Freight");
    expect(labels({ query: "fr" })).toEqual(["Friday", "Demand letter to Coastline Freight"]);
    expect(list({ query: "fr" })[0]).toMatchObject({ note: "Fri, Dec 25", chip: { label: "Fri, Dec 25", date: "2026-12-25" } });
    expect(labels({ query: "friday at 3" })).toEqual(["Fri, Dec 25, 3 PM"]);
    expect(labels({ query: "to" })).toEqual(["Today", "Tomorrow", "Demand letter to Coastline Freight"]);
    expect(labels({ query: "gm" })).toEqual(["Gmail"]);
    expect(labels({ query: "nobody" })).toEqual([]);
  });

  it("adds what the server found, once", () => {
    const found: NameEntry[] = [ENTRIES[1]!, { kind: "person", id: "old", name: "Samuel Boone", detail: null }];
    expect(labels({ query: "sam", found })).toEqual(["Sam Reyes", "Samuel Boone"]);
  });

  it("works out what a bare @ is for from the word before it", () => {
    expect(guessWant("Email ", "message")).toBe("who");
    expect(guessWant("Send it with the ", "message")).toBe("file");
    expect(guessWant("Email Dana with ", "message")).toBe("file");
    expect(guessWant("Schedule a call with ", "event")).toBe("who");
    expect(guessWant("Call Dana on ", "event")).toBe("time");
    expect(guessWant("Bill ", "invoice")).toBe("client");
    expect(guessWant("Post it through ", "message")).toBe("app");
    expect(guessWant("", "ask")).toBeNull();
  });

  it("has two usual times when no calendar was read, never on a weekend", () => {
    expect(usualTimes({ date: "2026-12-25", time: "09:00" })).toEqual([{ date: "2026-12-28", time: "10:00", note: null }, { date: "2026-12-28", time: "14:00", note: null }]);
    expect(chipOf({ kind: "date", label: "x" }).time).toBeNull();
  });
});
