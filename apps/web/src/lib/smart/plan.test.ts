import { describe, expect, it } from "vitest";
import { chipOf, flatText, OBJ, type Sentence, type SmartChip } from "./chips";
import { buildNames, type NameEntry } from "./names";
import { aboutOf, contactAt, cutOf, eventHref, eventTitle, factsOf, invoiceHref, joinDocuments, minutesOf, readinessOf, saying, scopeOf, whoseTime } from "./plan";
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
  { kind: "client", id: "coast", name: "Coastline Freight", detail: "Opposing party", opposed: { role: "Opposing party", matter: "Bellhaven contract dispute" } },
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
    expect(factsOf("message", say("Email ", by("ellis"), " ", by("lease")))).toBe("To Dana Ellis, about Lease amendment");
    expect(factsOf("event", say("Call ", by("ellis"), " ", FRIDAY, " on ", ZOOM))).toBe("With Dana Ellis, Fri, Dec 25, 10 AM, on Zoom");
    expect(factsOf("review", say("Review this"), "brief.pdf")).toBe("brief.pdf");
    expect(factsOf("message", say("Email ", by("ellis"), ", ", by("sam"), " and ", by("bell")))).toBe("To Dana Ellis and 2 others");
    expect(factsOf("ask", say("What is new?"))).toBe("");
    // What is looked up, chip or not.
    expect(factsOf("conflicts", say("Check for conflicts with Coastline Freight and ", by("ellis")))).toBe("Coastline Freight and Dana Ellis");
  });

  it("says whether it can go, the worst thing first", () => {
    const need = { want: "who", lead: "to", label: "who?", short: "Needs a person", must: false } as const;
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
    // What was pasted moves along too.
    expect(saying({ ...say("the hearing moved"), pasted: [{ from: 4, to: 11 }] }, "message").pasted).toEqual([{ from: 21, to: 28 }]);
  });

  it("asks for a whole review where the words say no more than which file", () => {
    const full = "List the risks, the missing clauses and every deadline, with the words each one comes from.";
    expect(flatText(saying(say("Review ", by("lease")), "review"))).toBe(`Review Lease amendment. ${full}`);
    expect(flatText(saying(say("Review this."), "review"))).toBe(`Review this. ${full}`);
    expect(flatText(saying(say("Review ", by("lease"), " for the renewal date"), "review"))).toBe("Review Lease amendment for the renewal date");
  });

  it("finds the client and matter it is about, or the chat's own", () => {
    expect(aboutOf(say("Bill ", by("ellis")), NAMES, {})).toEqual({ client: { id: "bell", name: "Bellhaven Marine Supply Inc." }, matter: null });
    expect(aboutOf(say("Bill ", by("m2")), NAMES, {})).toMatchObject({ client: { id: "bell" }, matter: { id: "m2" } });
    // A colleague is nobody's client.
    expect(aboutOf(say("Ask ", by("sam")), NAMES, {})).toEqual({ client: null, matter: null });
    expect(aboutOf(say("Bill them"), NAMES, { matterId: "m3" })).toMatchObject({ client: { id: "ridge" }, matter: { id: "m3" } });
  });

  it("bills and signs nobody it knows for someone it doesn't", () => {
    const nobody = { client: null, matter: null };
    const bellhaven = { clientId: "bell", matterId: "m1" };
    const pike = chipFor({ kind: "person", id: "pike", name: "Jordan Pike", detail: "Opposing counsel" });
    const names = buildNames([...ENTRIES, { kind: "person", id: "pike", name: "Jordan Pike", detail: "Opposing counsel" }]);
    for (const s of [
      say("Prepare an engagement letter for Jane Doe"),
      say("Prepare an engagement letter for Jane Doe about the ", by("m1")),
      say("Prepare an engagement letter for acme corp"),
      say("Prepare an engagement letter for a new client"),
      say("Draft a fee agreement with Coastal Freight Partners"),
      say("Bill Acme for the ", by("bell"), " call"),
      say("Send an NDA to IBM"),
      say("Prepare an invoice for Acme's December work"),
      say("Prepare an engagement letter for ", pike),
      say("Prepare an engagement letter for ", pike, " about the ", by("m1")),
    ])
      expect([flatText(s), aboutOf(s, names, bellhaven)]).toEqual([flatText(s), nobody]);
  });

  it("goes by who it is for, not by who is named first", () => {
    const bell = { id: "bell", name: "Bellhaven Marine Supply Inc." };
    const at = (s: Sentence, scope = {}) => {
      const { client, matter } = aboutOf(s, NAMES, scope);
      return [client?.id ?? null, matter?.id ?? null];
    };
    expect(at(say("Send ", by("ridge"), " a copy and bill ", by("bell")))).toEqual(["bell", null]);
    expect(at(say("Prepare an invoice for ", by("sam"), "'s time on the ", by("m1")))).toEqual(["bell", "m1"]);
    expect(at(say("Prepare an engagement letter for ", by("bell"), " on the ", by("m2")))).toEqual(["bell", "m2"]);
    expect(at(say("Prepare an engagement letter for ", by("ridge"), " like the ", by("m2")))).toEqual(["ridge", null]);
    expect(at(say("Send ", by("ellis"), " an engagement letter"))).toEqual(["bell", null]);
    // New at a client we have.
    expect(aboutOf(say("Prepare an engagement letter for Jane Smith at ", by("bell")), NAMES, {})).toEqual({ client: bell, matter: null });
    // A month, a subject and a colleague's hours name no one: it's the chat's own.
    for (const text of ["Invoice for December", "Prepare an invoice for Delaware filing work", "Prepare an invoice for IP work"]) expect([text, at(say(text), { clientId: "bell", matterId: "m1" })]).toEqual([text, ["bell", "m1"]]);
    expect(at(say("Prepare an engagement letter for a new matter"), { clientId: "bell", matterId: "m1" })).toEqual(["bell", null]);
  });

  it("reads who and what out of the person's own words, not a text they paste", () => {
    const own = "Prepare an invoice\n";
    const letter = "Please bill Acme Corp. for the storage. ".repeat(10);
    const s: Sentence = { scan: own + letter, chips: [], pasted: [{ from: own.length, to: own.length + letter.length }] };
    expect(aboutOf(s, NAMES, { clientId: "bell" })).toMatchObject({ client: { id: "bell" } });
    const call: Sentence = { scan: `Schedule a call\nThe hearing took 3 hours. ${letter}`, chips: [], pasted: [{ from: 16, to: 42 + letter.length }] };
    expect(eventTitle(call)).toBe("Call");
    expect(minutesOf(call)).toBe(30);
    expect(eventHref(call, NAMES, "America/New_York")).toBe("/calendar/event/new?title=Call");
  });

  it("files a new chat on the first client or matter named, never on a person or the other side", () => {
    expect(scopeOf(say("What is due on ", by("m2"), " for ", by("ridge"), "?"), NAMES)).toEqual({ kind: "matter", matter: { id: "m2", name: "Bellhaven lease renewal" }, clientId: "bell" });
    expect(scopeOf(say("Email ", by("ellis"), " about ", by("ridge")), NAMES)).toEqual({ kind: "client", client: { id: "ridge", name: "Ridgeway Holdings LLC" } });
    expect(scopeOf(say("Answer ", by("coast"), "'s letter for ", by("bell")), NAMES)).toEqual({ kind: "client", client: { id: "bell", name: "Bellhaven Marine Supply Inc." } });
    expect(scopeOf(say("Ask ", by("ellis"), " about ", by("lease")), NAMES)).toEqual({ kind: "unfiled" });
    // Gone, or behind a wall since: not a name any more.
    expect(scopeOf(say("Bill ", chipOf({ kind: "client", id: "gone", label: "Gone" })), NAMES)).toEqual({ kind: "unfiled" });
  });

  it("sends an agreement to whoever is named at that client", () => {
    const s = say("An NDA for ", by("sam"), " and ", by("ellis"));
    expect(contactAt(s, NAMES, "bell")).toBe("ellis");
    expect(contactAt(s, NAMES, "ridge")).toBeNull();
    expect(contactAt(s, NAMES, null)).toBeNull();
  });

  it.each([
    [["Email ", by("ellis"), " with ", by("lease")], 1, "Email Dana Ellis"],
    [["Email ", by("ellis"), " and ", by("sam"), " today"], 1, "Email Dana Ellis today"],
    [["Email ", by("ellis"), " and ", by("sam"), " today"], 0, "Email Sam Reyes today"],
    [["Review the ", by("lease"), " and my notes"], 0, "Review my notes"],
    [["Send ", by("ellis"), " ", by("lease"), ", including the ", by("m1")], 2, "Send Dana Ellis Lease amendment"],
    [[by("ellis"), " and ", by("sam"), " are free"], 0, "Sam Reyes are free"],
    [[by("lease")], 0, ""],
  ] as const)("takes a chip out with the words that joined it on %#", (parts, nth, left) => {
    const s = say(...parts);
    const { from, to } = cutOf(s, s.chips[nth]!.at);
    const gone = s.chips.filter((c) => c.at < from || c.at >= to);
    expect(flatText({ scan: s.scan.slice(0, from) + s.scan.slice(to), chips: gone })).toBe(left);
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
    [say("Call ", by("ellis"), " ", FRIDAY, " for 30 minutes"), "Call with Dana Ellis"],
    [say("Call @Jordan about the lease ", FRIDAY, " for an hour"), "Call with Jordan about the lease"],
    [say("Prep for 2 hour deposition ", FRIDAY), "Prep for 2 hour deposition"],
  ])("names the event %#", (s, title) => expect(eventTitle(s)).toBe(title));

  it("names the event by the sentence that asks for it, and never by a page of notes", () => {
    expect(eventTitle(say("The lease is up in May. Schedule a call with ", by("ellis"), " ", FRIDAY, ". Ask about the pier."))).toBe("Call with Dana Ellis");
    const long = eventTitle(say("Schedule a call with ", by("ellis"), ` about ${"the pier and the warehouse ".repeat(12)}`));
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long).toMatch(/^Call with Dana Ellis about the pier .*\b(?:the|pier|and|warehouse)$/);
  });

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
