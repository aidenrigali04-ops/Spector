import { describe, expect, it } from "vitest";
import { cardOf, type CardReading } from "./card";
import { chipOf } from "./chips";
import { buildNames, type NameEntry } from "./names";
import { chipFor, dateChip } from "./recognize";

const ENTRIES: NameEntry[] = [
  { kind: "person", id: "dana", name: "Dana Okafor", detail: "Owner", member: true, you: true },
  { kind: "person", id: "ellis", name: "Dana Ellis", detail: "Primary contact · Bellhaven", clientId: "bell" },
  { kind: "client", id: "bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "matter", id: "m1", name: "Bellhaven contract dispute", detail: "2026-0001 · Bellhaven Marine Supply Inc.", number: "2026-0001", clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "document", id: "lease", name: "Lease amendment: Pier 4 warehouse", detail: "Bellhaven lease renewal", clientId: "bell" },
];
const NAMES = buildNames(ENTRIES);
const card = (chip: Parameters<typeof cardOf>[0], over: Partial<CardReading> = {}) =>
  cardOf(chip, { names: NAMES, now: { date: "2026-12-23", time: "10:00" }, about: {}, warning: null, check: undefined, document: undefined, day: undefined, chats: [], reads: true, ...over });
const rows = (c: ReturnType<typeof card>) => c.rows.map((r) => [r.label, r.note]);

describe("a chip's card", () => {
  it("offers someone else with the same name, and a contact's own page", () => {
    const c = card(chipFor(ENTRIES[0]!, "Dana"));
    expect(c).toMatchObject({ title: "Dana Okafor", about: "You", heading: "Someone else?", open: null });
    expect(rows(c)).toEqual([["Dana Ellis", "Primary contact · Bellhaven"]]);
    // The words it was made from come along, so Backspace still gives them back.
    expect(c.rows[0]!.act).toMatchObject({ do: "swap", chip: { id: "ellis", raw: "Dana" } });
    expect(card(chipFor(ENTRIES[1]!)).open).toEqual({ href: "/clients/people/ellis", label: "Open contact" });
  });

  it("moves between a client and its matters", () => {
    expect(card(chipFor(ENTRIES[2]!))).toMatchObject({ heading: "One of their matters", about: "Client", open: { href: "/clients/bell" }, rows: [{ label: "Bellhaven contract dispute", note: "2026-0001" }] });
    expect(card(chipFor(ENTRIES[3]!))).toMatchObject({ about: "2026-0001 · Bellhaven Marine Supply Inc.", open: { href: "/matters/m1" }, rows: [{ label: "Bellhaven Marine Supply Inc.", note: "The client" }] });
  });

  it("reads the whole of a document, or one part of it", () => {
    const document = { id: "lease", title: "Lease amendment: Pier 4 warehouse", text: "Term one two three. Rent four five.", words: 7, parts: [{ title: "Term", level: 1, from: 0, to: 19 }, { title: "Rent", level: 1, from: 20, to: 35 }] };
    const c = card(chipFor(ENTRIES[4]!, "the lease"), { document });
    expect(c.heading).toBe("Read");
    expect(rows(c)).toEqual([["The whole document", "7 words"], ["Term", "4 words"], ["Rent", "3 words"], ["Choose another file", null]]);
    expect(c.rows[0]!.on).toBe(true);
    const part = (c.rows[1]!.act as { chip: ReturnType<typeof chipOf> }).chip;
    expect(part).toMatchObject({ label: "Lease amendment: Pier 4 warehouse, Term", part: "Term", raw: "the lease" });
    // From the part, back to the whole: its name never grows.
    expect((card(part, { document }).rows[0]!.act as { chip: { label: string } }).chip.label).toBe("Lease amendment: Pier 4 warehouse");
    expect(card(part, { document }).rows[1]!.on).toBe(true);
    // One heading over all of it is the whole document again.
    expect(rows(card(chipFor(ENTRIES[4]!), { document: { ...document, parts: [{ title: "Lease", level: 1, from: 0, to: 35 }] } }))).toEqual([["The whole document", "7 words"], ["Choose another file", null]]);
    expect(card(chipFor(ENTRIES[4]!)).loading).toBe(true);
    expect(card(chipFor(ENTRIES[4]!), { document: null })).toMatchObject({ tone: "warn", loading: false });
  });

  it("a document in a sentence that opens another page is only named: its card says so, and offers no part to read", () => {
    const c = card(chipFor(ENTRIES[4]!, "the lease"), { reads: false });
    expect(c.about).toBe("Bellhaven lease renewal · Named here, not read");
    expect(c.loading).toBe(false);
    expect(rows(c)).toEqual([]);
  });

  it("offers times that are free, and says when someone is busy", () => {
    const friday = dateChip("2026-12-25", "10:00", "2026-12-23", "Friday at 10");
    expect(card(friday, { day: { busy: null, free: ["10:00", "13:00"] } })).toMatchObject({ about: "Free then.", rows: [{ label: "1 PM", note: "Free" }, { label: "Fri, Jan 1, 10 AM", note: "A week later" }] });
    const busy = card(friday, { day: { busy: { name: "Sam Reyes", until: "11:30" }, free: ["13:00"] }, warning: { at: 0, tone: "warn", text: "Sam is busy until 11:30 AM.", short: "Sam is busy then", fixes: [] } });
    expect(busy).toMatchObject({ about: "Sam is busy until 11:30 AM.", tone: "warn", heading: "Free instead" });
    // Nobody's calendar was read: the other half of the day, and a week later.
    expect(rows(card(friday))).toEqual([["Fri, Dec 25, 10 PM", null], ["Fri, Jan 1, 10 AM", "A week later"]]);
    expect(rows(card(dateChip("2026-12-25", null, "2026-12-23")))).toEqual([["Fri, Jan 1", "A week later"]]);
  });

  it("says what the book prints for a citation, and where to read it", () => {
    const roe = chipOf({ kind: "case", label: "Roe v. Wade, 410 U.S. 113 (1973)" });
    expect(card(roe).about).toBe("Looking it up…");
    expect(card(roe, { check: { state: "ok", said: "Roe v. Wade starts on that page.", note: null, link: { href: "https://example.org", label: "Read it" } } })).toMatchObject({ about: "Roe v. Wade starts on that page.", open: { label: "Read it" } });
    expect(card(roe, { check: null }).about).toBe("That doesn't read as a citation.");
  });

  it("says an app can't be connected yet, and opens its page", () => {
    expect(card(chipOf({ kind: "app", id: "drive", label: "Google Drive" }))).toMatchObject({ title: "Google Drive", rows: [{ label: "See what Google Drive will do", note: "Coming soon", act: { do: "app", id: "drive" } }] });
    expect(card(chipOf({ kind: "app", label: "email" }))).toMatchObject({ title: "Email", rows: [{ act: { do: "app", id: null } }] });
  });
});
