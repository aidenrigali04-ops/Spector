import { describe, expect, it } from "vitest";
import { chipOf, flatText, OBJ, type Sentence, type SmartChip } from "./chips";
import { buildNames, type NameEntry } from "./names";
import { aboutOf, eventHref, eventTitle, factsOf, invoiceHref, joinDocuments, minutesOf, readinessOf, saying, whoseTime } from "./plan";
import { chipFor, dateChip } from "./recognize";

const ENTRIES: NameEntry[] = [
  { kind: "person", id: "dana", name: "Dana Okafor", detail: "Owner", member: true, you: true },
  { kind: "person", id: "sam", name: "Sam Reyes", detail: "Attorney", member: true },
  { kind: "person", id: "ellis", name: "Dana Ellis", detail: "Primary contact · Bellhaven", clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "client", id: "bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "client", id: "ridge", name: "Ridgeway Holdings LLC", detail: null },
  { kind: "matter", id: "m1", name: "Bellhaven contract dispute", detail: null, number: "2026-0001", clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "matter", id: "m2", name: "Bellhaven lease renewal", detail: null, number: "2026-0002", clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "matter", id: "m3", name: "Ridgeway acquisition review", detail: null, number: "2026-0003", clientId: "ridge", clientName: "Ridgeway Holdings LLC" },
  { kind: "document", id: "lease", name: "Lease amendment", detail: null },
];
const NAMES = buildNames(ENTRIES);
const by = (id: string) => chipFor(ENTRIES.find((e) => e.id === id)!);
const FRIDAY = dateChip("2026-12-25", "10:00", "2026-12-23");
const ZOOM = chipOf({ kind: "app", id: "zoom", label: "Zoom" });
/** The sentence from its pieces: words and chips in turn. */
const say = (...parts: (string | SmartChip)[]): Sentence => {
  let scan = "";
  const chips: { at: number; chip: SmartChip }[] = [];
  for (const p of parts) {
    if (typeof p !== "string") chips.push({ at: scan.length, chip: p });
    scan += typeof p === "string" ? p : OBJ;
  }
  return { scan, chips };
};

describe("what a sentence amounts to", () => {
  it("says what it carries", () => {
    expect(factsOf("message", say("Email ", by("ellis"), " ", by("lease")))).toBe("To Dana Ellis, with Lease amendment");
    expect(factsOf("event", say("Call ", by("ellis"), " ", FRIDAY, " on ", ZOOM))).toBe("With Dana Ellis, Fri, Dec 25, 10 AM, on Zoom");
    expect(factsOf("review", say("Review this"), "brief.pdf")).toBe("brief.pdf");
    expect(factsOf("message", say("Email ", by("ellis"), ", ", by("sam"), " and ", by("bell")))).toBe("To Dana Ellis and 2 others");
    expect(factsOf("ask", say("What is new?"))).toBe("");
  });

  it("says whether it can go, the worst thing first", () => {
    const need = { want: "who", lead: "to", label: "who?", must: false } as const;
    const warn = { at: 0, tone: "warn", text: "", short: "To the other side", fixes: [] } as const;
    expect(readinessOf(null, [])).toEqual({ text: "Ready", tone: "ready" });
    expect(readinessOf(need, [])).toEqual({ text: "Needs a person", tone: "needs" });
    expect(readinessOf(null, [warn])).toEqual({ text: "To the other side", tone: "needs" });
    expect(readinessOf(need, [{ ...warn, tone: "problem", short: "Marked privileged" }])).toEqual({ text: "Marked privileged", tone: "problem" });
  });

  it("says the function where the words don't, and moves the chips along", () => {
    const s = saying(say("the hearing moved, tell ", by("ellis")), "message");
    expect(flatText(s)).toBe("Write a message: the hearing moved, tell Dana Ellis");
    expect(s.scan[s.chips[0]!.at]).toBe(OBJ);
    const said = say("Email ", by("ellis"));
    expect(saying(said, "message")).toBe(said);
    expect(saying(say("What is a lien?"), "ask")).toEqual(say("What is a lien?"));
  });

  it("finds the client and matter it is about, or the chat's own", () => {
    expect(aboutOf(say("Bill ", by("ellis")), NAMES, {})).toEqual({ client: { id: "bell", name: "Bellhaven Marine Supply Inc." }, matter: null });
    expect(aboutOf(say("Bill ", by("m2")), NAMES, {})).toMatchObject({ client: { id: "bell" }, matter: { id: "m2" } });
    // A colleague is nobody's client.
    expect(aboutOf(say("Ask ", by("sam")), NAMES, {})).toEqual({ client: null, matter: null });
    expect(aboutOf(say("Bill them"), NAMES, { matterId: "m3" })).toMatchObject({ client: { id: "ridge" }, matter: { id: "m3" } });
  });

  it("opens an invoice on the matter meant, and lets the page ask when there are several", () => {
    expect(invoiceHref(say("Bill ", by("m1")), NAMES, {})).toBe("/invoices/new?matter=m1");
    expect(invoiceHref(say("Bill ", by("ridge")), NAMES, {})).toBe("/invoices/new?matter=m3");
    expect(invoiceHref(say("Bill ", by("bell")), NAMES, {})).toBe("/invoices/new");
  });

  it.each([
    [say("Schedule a call with ", by("ellis"), " ", FRIDAY, " about the lease"), "Call with Dana Ellis about the lease"],
    [say("Call ", by("ellis"), " on ", FRIDAY), "Call with Dana Ellis"],
    [say("Please book ", by("sam"), " for ", FRIDAY, "."), "Meeting with Sam Reyes"],
    [say("Meet with ", by("sam"), " and ", by("ellis"), " at ", FRIDAY, " on ", ZOOM), "Meeting with Sam Reyes and Dana Ellis"],
    [say("Remind me to file the answer on ", FRIDAY), "File the answer"],
    [say("Find a time with ", by("sam")), "Meeting with Sam Reyes"],
    [say("Put the Ridgeway closing on my calendar ", FRIDAY), "The Ridgeway closing"],
    [say("Zoom with ", by("ellis"), " ", FRIDAY), "Zoom with Dana Ellis"],
    [say("Schedule the hearing for ", FRIDAY), "Hearing"],
    [say("Schedule closing ", FRIDAY), "Closing"],
  ])("names the event %#", (s, title) => expect(eventTitle(s)).toBe(title));

  it("opens the calendar's own page with the time, the length and the colleagues", () => {
    const url = new URL(eventHref(say("Call ", by("ellis"), " and ", by("sam"), " ", FRIDAY), NAMES, "America/New_York"), "https://x.test");
    expect(url.pathname).toBe("/calendar/event/new");
    expect(Object.fromEntries(url.searchParams)).toEqual({ start: "2026-12-25T15:00:00.000Z", end: "2026-12-25T15:30:00.000Z", title: "Call with Dana Ellis and Sam Reyes", guest: "sam" });
    const day = new URL(eventHref(say("Schedule a deposition ", dateChip("2026-12-28", null, "2026-12-23"), " on ", by("m1")), NAMES, "America/New_York"), "https://x.test");
    expect(Object.fromEntries(day.searchParams)).toMatchObject({ allDay: "true", start: "2026-12-28", end: "2026-12-29", kind: "deposition", matter: "m1" });
    expect(eventHref(say("Book a time"), NAMES, "America/New_York")).toBe("/calendar/event/new?title=Meeting");
  });

  it("takes the length from the words", () => {
    expect(minutesOf(say("Call for an hour"))).toBe(60);
    expect(minutesOf(say("a 45 minute call"))).toBe(45);
    expect(minutesOf(say("Call Dana"))).toBe(30);
    expect(minutesOf(say("Meet Dana for half an hour"))).toBe(30);
    expect(minutesOf(say("Meet Dana"))).toBe(60);
  });

  it("reads a time against your calendar and your colleagues'", () => {
    expect(whoseTime(say("Call ", by("ellis"), " and ", by("sam")), NAMES)).toEqual(["dana", "sam"]);
  });

  it("sends several documents under their names", () => {
    expect(joinDocuments([])).toBeNull();
    expect(joinDocuments([{ name: "Lease", text: "A" }])).toEqual({ name: "Lease", text: "A" });
    expect(joinDocuments([{ name: "Lease", text: "A" }, { name: "Letter", text: "B" }])).toEqual({ name: "Lease and Letter", text: "# Lease\n\nA\n\n# Letter\n\nB" });
  });
});
