import { describe, expect, it } from "vitest";
import { shelve } from "@/components/site/cites/books";
import books from "@/components/site/cites/books-data.json";
import { chipOf, EMPTY_SENTENCE, flatText, OBJ, type Sentence } from "./chips";
import { buildNames, type NameEntry } from "./names";
import { chipFor, readSentence, recognize, strangers, type View } from "./recognize";

const ENTRIES: NameEntry[] = [
  { kind: "person", id: "dana", name: "Dana Okafor", detail: "Owner", member: true, you: true },
  { kind: "person", id: "aiden", name: "Aiden Rigali", detail: "Primary contact" },
  { kind: "client", id: "bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "matter", id: "m1", name: "Bellhaven contract dispute", detail: "2026-0001", clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "document", id: "lease", name: "Lease amendment: Pier 4 warehouse", detail: null, clientId: "bell" },
];
const NAMES = buildNames(ENTRIES);
const SHELVES = shelve(books as (string | number)[][]);
const view = (over: Partial<View> = {}): View => ({ names: NAMES, now: { date: "2026-12-23", time: "10:00" }, fn: "message", connected: [], shelves: SHELVES, caret: -1, settled: true, about: {}, dismissed: new Set(), ...over });
const plain = (scan: string): Sentence => ({ scan, chips: [] });
const read = (s: Sentence, over?: Partial<View>) => recognize(s, view(over)).map((f) => [s.scan.slice(f.from, f.to), f.chip.kind, f.chip.label]);

describe("chips in a sentence", () => {
  it("finds everything the sentence names", () => {
    expect(read(plain("Send an email to Aiden about the lease amendment on Friday at 10"))).toEqual([
      ["email", "app", "email"],
      ["Aiden", "person", "Aiden Rigali"],
      ["lease amendment", "document", "Lease amendment: Pier 4 warehouse"],
      ["Friday at 10", "date", "Fri, Dec 25, 10 AM"],
    ]);
    expect(read(plain("The Bellhaven contract dispute"))).toEqual([["Bellhaven contract dispute", "matter", "Bellhaven contract dispute"]]);
    expect(read(plain("the Bellhaven lease amendment"))).toEqual([["Bellhaven lease amendment", "document", "Lease amendment: Pier 4 warehouse"]]);
    expect(read(EMPTY_SENTENCE)).toEqual([]);
  });

  it("finds a citation with its case's name, and none in a long brief", () => {
    const text = "Is Roe v. Wade, 410 U.S. 113 (1973) still good?";
    expect(read(plain(text), { fn: "ask" })).toEqual([["Roe v. Wade, 410 U.S. 113 (1973)", "case", "Roe v. Wade, 410 U.S. 113 (1973)"]]);
    expect(read(plain("Roe v. Wade, 410 U.S. 113"), { fn: "ask", settled: false, caret: 25 })).toEqual([]);
    expect(read(plain(`${text} ${"word ".repeat(300)}`), { fn: "ask" })).toEqual([]);
    expect(read(plain(text), { fn: "ask", shelves: null })).toEqual([]);
  });

  it("lets a chip take in the words after it when the two are one thing", () => {
    const bell = chipFor(ENTRIES[2]!, "Bellhaven");
    const s: Sentence = { scan: `The ${OBJ} contract dispute is on`, chips: [{ at: 4, chip: bell }] };
    expect(recognize(s, view())).toMatchObject([{ from: 4, to: 22, chip: { kind: "matter", raw: "Bellhaven contract dispute" } }]);
    const friday = chipOf({ kind: "date", label: "Fri, Dec 25", date: "2026-12-25", raw: "Friday" });
    expect(recognize({ scan: `${OBJ} ${OBJ} at 10`, chips: [{ at: 0, chip: bell }, { at: 2, chip: friday }] }, view())).toMatchObject([{ from: 2, to: 9, chip: { time: "10:00", raw: "Friday at 10" } }]);
    // One picked from the list stays what was picked.
    expect(recognize({ scan: `${OBJ} contract dispute`, chips: [{ at: 0, chip: { ...bell, raw: "" } }] }, view())).toEqual([]);
  });

  it("gives a chip's words back when the next one makes it somebody else", () => {
    const dana = chipFor(ENTRIES[0]!, "Dana");
    const scan = `Email ${OBJ} Whitlock`;
    expect(strangers({ scan, chips: [{ at: 6, chip: dana }] }, view({ caret: scan.length }))).toEqual([6]);
    expect(strangers({ scan: `Email ${OBJ} Friday`, chips: [{ at: 6, chip: dana }] }, view({ caret: 14 }))).toEqual([]);
    expect(strangers({ scan, chips: [{ at: 6, chip: { ...dana, raw: "" } }] }, view({ caret: scan.length }))).toEqual([]);
  });

  it("leaves what was kept as words alone, and every word in it", () => {
    const kept = (...words: string[]) => ({ dismissed: new Set(words) });
    expect(read(plain("Ask Dana Okafor and Aiden"), kept("dana okafor"))).toEqual([["Aiden", "person", "Aiden Rigali"]]);
    expect(read(plain("Ask Mr. Rigali or @Aiden"), kept("mr. rigali", "aiden"))).toEqual([]);
    expect(read(plain("Read the Bellhaven lease amendment"), kept("bellhaven lease amendment"))).toEqual([]);
    // One word of a name kept plain says nothing of the whole of it.
    expect(read(plain("Ask Dana Okafor"), kept("dana"))).toEqual([["Dana Okafor", "person", "Dana Okafor"]]);
  });

  it("reads a long text around the caret, and all of it once it's finished", () => {
    const early = `Ask Aiden first. ${"The rest is what they wrote to us. ".repeat(150)}`;
    const scan = `${early}Then ${OBJ} and Dana about it`;
    const s: Sentence = { scan, chips: [{ at: early.length + 5, chip: chipFor(ENTRIES[1]!, "Aiden") }] };
    const typing = readSentence(s, view({ caret: scan.length, settled: false })).found;
    expect(typing.map((f) => [scan.slice(f.from, f.to), f.chip.label])).toEqual([["Dana", "Dana Okafor"]]);
    expect(readSentence(s, view()).found.map((f) => f.chip.label)).toEqual(["Aiden Rigali", "Dana Okafor"]);
  });

  it("reads a day alone only where something is booked", () => {
    const days = (scan: string, fn: View["fn"]) => read(plain(scan), { fn }).filter(([, kind]) => kind === "date").map(([raw]) => raw);
    expect(days("Schedule a call Friday", "event")).toEqual(["Friday"]);
    // As likely last Friday, and a chip would say the next one.
    expect(days("Tell them we filed it Friday", "message")).toEqual([]);
    expect(days("Tell them the hearing is Friday at 10", "message")).toEqual(["Friday at 10"]);
    expect(days("Notes from the call: he paid on Friday", "debrief")).toEqual([]);
  });

  it("knows a file by one word once the sentence says whose", () => {
    const files = (s: Sentence, over?: Partial<View>) => recognize(s, view({ fn: "ask", ...over })).filter((f) => f.chip.kind === "document").map((f) => s.scan.slice(f.from, f.to));
    const about = (kind: "client" | "person", id: string): Sentence => ({ scan: `What does the amendment say about ${OBJ}?`, chips: [{ at: 34, chip: chipFor(ENTRIES.find((e) => e.kind === kind && e.id === id)!) }] });
    expect(files(plain("What does the amendment say?"))).toEqual([]);
    expect(files(plain("What does the amendment say?"), { about: { clientId: "bell" } })).toEqual(["amendment"]);
    expect(files(about("client", "bell"))).toEqual(["amendment"]);
    // A colleague is nobody's client.
    expect(files(about("person", "dana"))).toEqual([]);
    expect(files(about("client", "bell"), { held: ["Harbor Point.pdf"] })).toEqual([]);
  });

  it("makes no chip of anything inside a text pasted in to be read", () => {
    const letter = `Dear Aiden, Dana Okafor asked about the Bellhaven contract dispute.\nPlease write by Friday at 10.`;
    const own = "Ask Dana what this means:\n";
    const scan = own + letter;
    const s: Sentence = { scan, chips: [], pasted: [{ from: own.length, to: scan.length }] };
    expect(readSentence(s, view()).found.map((f) => scan.slice(f.from, f.to))).toEqual(["Dana"]);
    // The same words typed are the person's own.
    expect(readSentence(plain(scan), view()).found.length).toBeGreaterThan(3);
  });

  it("reads the same whether or not chips came first", () => {
    const s: Sentence = { scan: `Email ${OBJ} and Dana`, chips: [{ at: 6, chip: chipFor(ENTRIES[1]!, "Aiden") }] };
    expect(read(s)).toEqual([["Email", "app", "Email"], ["Dana", "person", "Dana Okafor"]]);
    expect(flatText(s)).toBe("Email Aiden Rigali and Dana");
  });
});
