import { describe, expect, it } from "vitest";
import { alsoCalled, buildNames, documentsIn, namesIn, type NameEntry, type Reading } from "./names";

/* The sample firm (Marrow & Lisle LLP), with a few people added whose names are also words. */
const PEOPLE: NameEntry[] = [
  { kind: "person", id: "dana", name: "Dana Okafor", detail: "Owner", member: true, you: true },
  { kind: "person", id: "sam", name: "Sam Reyes", detail: "Attorney", member: true },
  { kind: "person", id: "priya", name: "Priya Natarajan", detail: "Paralegal", member: true },
  { kind: "person", id: "aiden", name: "Aiden Rigali", detail: "Primary contact at Bellhaven Marine", clientId: "bell" },
  { kind: "person", id: "aiden2", name: "Aiden Brooks", detail: "Witness" },
  { kind: "person", id: "mark", name: "Mark Whitfield", detail: "Opposing counsel", opposed: { role: "Opposing counsel", matter: "Bellhaven contract dispute" } },
  { kind: "person", id: "will", name: "Will Grant", detail: null },
  { kind: "person", id: "virginia", name: "Virginia Cole", detail: null },
  { kind: "person", id: "jose", name: "José Álvarez", detail: null },
];
const RECORDS: NameEntry[] = [
  { kind: "client", id: "bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "client", id: "ridge", name: "Ridgeway Holdings LLC", detail: null },
  { kind: "client", id: "first", name: "First National Partners LLC", detail: null },
  { kind: "client", id: "rian", name: "Rian Murshed", detail: null, individual: true },
  { kind: "matter", id: "m1", name: "Bellhaven contract dispute", detail: "2026-0001", number: "2026-0001", clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "matter", id: "m2", name: "Bellhaven lease renewal", detail: "2026-0002", number: "2026-0002", clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "matter", id: "m3", name: "Ridgeway acquisition review", detail: "2026-0003", number: "2026-0003", clientId: "ridge", clientName: "Ridgeway Holdings LLC" },
];
const DOCS: NameEntry[] = [
  { kind: "document", id: "demand", name: "Demand letter to Coastline Freight", detail: null, clientId: "bell", matterId: "m1" },
  { kind: "document", id: "memo", name: "Research memo: notice and cure", detail: null, clientId: "bell", matterId: "m1", privileged: true },
  { kind: "document", id: "lease", name: "Lease amendment: Pier 4 warehouse", detail: null, clientId: "bell", matterId: "m2" },
  { kind: "document", id: "engagement", name: "Engagement letter", detail: null, clientId: "ridge", matterId: "m3" },
  { kind: "document", id: "diligence", name: "Due diligence request list", detail: null, clientId: "ridge", matterId: "m3" },
  { kind: "document", id: "hold", name: "Litigation hold notice", detail: null, clientId: "bell", matterId: "m1" },
  { kind: "document", id: "file", name: "coastline_invoice-0419.pdf", detail: null, clientId: "bell" },
];
const NAMES = buildNames([...PEOPLE, ...RECORDS, ...DOCS]);

/** Read as finished text: the person paused after it. */
const read = (over: Partial<Reading> = {}): Reading => ({ caret: -1, settled: true, about: {}, dismissed: new Set(), ...over });
const found = (text: string, over?: Partial<Reading>) => namesIn(text, NAMES, read(over)).map((f) => [text.slice(f.from, f.to), f.entry.id]);
const docs = (text: string, over?: Partial<Reading>) => documentsIn(text, NAMES, read(over)).map((f) => [text.slice(f.from, f.to), f.entry.id]);
/** Read while typing: the caret is at the end. */
const typing = (text: string) => namesIn(text, NAMES, read({ caret: text.length, settled: false })).map((f) => [text.slice(f.from, f.to), f.entry.id]);

describe("people", () => {
  it("knows someone by a first, last or full name, whatever the case or accents", () => {
    expect(found("Send an email to aiden rigali")).toEqual([["aiden rigali", "aiden"]]);
    expect(found("ask priya about it")).toEqual([["priya", "priya"]]);
    expect(found("What did Reyes say?")).toEqual([["Reyes", "sam"]]);
    expect(found("write to jose alvarez")).toEqual([["jose alvarez", "jose"]]);
    expect(found("Mr. Reyes and Sam's notes")).toEqual([["Mr. Reyes", "sam"], ["Sam", "sam"]]);
  });

  it("says how many others share the name, and puts the chat's own first", () => {
    const [first] = namesIn("Email Aiden", NAMES, read());
    expect(first).toMatchObject({ entry: { id: "aiden" }, others: 1 });
    expect(alsoCalled(NAMES, { kind: "person", id: "aiden", label: "Aiden Rigali" }, "Aiden", {}).map((e) => e.id)).toEqual(["aiden2"]);
    // Picked by the whole name, the other Aiden is still one click away.
    expect(alsoCalled(NAMES, { kind: "person", id: "aiden", label: "Aiden Rigali" }, "", {}).map((e) => e.id)).toEqual(["aiden2"]);
  });

  it("leaves a name that is also a word alone, unless it is plainly a name", () => {
    for (const text of ["Will this hold up?", "will the court grant it", "Mark the exhibits", "Please mark exhibit 4", "under Virginia law", "in Virginia", "The Grant is signed", "Grant the motion"]) {
      expect([text, found(text)]).toEqual([text, []]);
    }
    expect(found("Ask Mark about the exhibits")).toEqual([["Mark", "mark"]]);
    expect(found("Email Will and Virginia")).toEqual([["Will", "will"], ["Virginia", "virginia"]]);
    expect(found("Will Grant called")).toEqual([["Will Grant", "will"]]);
    expect(found("ask @mark")).toEqual([["@mark", "mark"]]);
  });

  it("doesn't take a stranger for someone we know", () => {
    expect(found("Email Dana Whitlock")).toEqual([]);
    expect(found("Maria Reyes called")).toEqual([]);
    expect(found("Email Sam Friday")).toEqual([["Sam", "sam"]]);
    expect(found("sam@reyes.com wrote")).toEqual([]);
  });
});

describe("names that are ordinary words", () => {
  const entries: NameEntry[] = [
    { kind: "client", id: "commercial", name: "Commercial Real Estate LLC", detail: null },
    { kind: "client", id: "general", name: "General Dynamics Supply Co.", detail: null },
    { kind: "client", id: "harbor", name: "Harbor", detail: null },
    { kind: "matter", id: "injury", name: "Personal injury", detail: null, number: "2026-0009", clientId: "harbor", clientName: "Harbor" },
    { kind: "matter", id: "estate", name: "Estate of Mary Cole", detail: null, clientId: "harbor", clientName: "Harbor" },
    { kind: "matter", id: "smith", name: "Smith v. Jones", detail: null, clientId: "harbor", clientName: "Harbor" },
    { kind: "person", id: "will", name: "Will Grant", detail: null },
  ];
  const names = buildNames(entries, new Set("commercial real estate general supply personal injury harbor".split(" ")));
  const ids = (text: string) => namesIn(text, names, read()).map((f) => f.entry.id);

  it("leaves the words alone where they say what they mean", () => {
    for (const text of ["our commercial real estate practice", "Commercial leases in Ohio", "a personal injury claim", "Personal injury claims in Texas?", "the general rule", "General contractors need a license", "a safe harbor for the filing", "the judge will grant the motion", "Will grant money be taxed?"])
      expect([text, ids(text)]).toEqual([text, []]);
  });

  it("knows them written as names", () => {
    expect(ids("Bill Commercial Real Estate for June")).toEqual(["commercial"]);
    expect(ids("bill commercial real estate llc")).toEqual(["commercial"]);
    expect(ids("Is General Dynamics Supply a client?")).toEqual(["general"]);
    expect(ids("What is due on Personal injury?")).toEqual(["injury"]);
    expect(ids("open @personal injury")).toEqual(["injury"]);
    expect(ids("open 2026-0009")).toEqual(["injury"]);
    expect(ids("Email Will Grant")).toEqual(["will"]);
    // Parties, or somebody's name in it: nothing else is called that.
    expect(ids("where are we on smith v. jones")).toEqual(["smith"]);
    expect(ids("Ask Harbor about it")).toEqual(["harbor"]);
  });
});

describe("clients and matters", () => {
  it("knows a client without its Inc., or by a first word that is only theirs", () => {
    expect(found("Bill Bellhaven Marine Supply, Inc. for June")).toEqual([["Bellhaven Marine Supply, Inc", "bell"]]);
    expect(found("bill bellhaven")).toEqual([["bellhaven", "bell"]]);
    expect(found("Bill Bellhaven LLC for June")).toEqual([["Bellhaven LLC", "bell"]]);
    expect(found("Is Bellhaven Airlines a client?")).toEqual([]);
    expect(found("The Bellhaven NDA")).toEqual([["Bellhaven", "bell"]]);
    expect(found("our first national strategy")).toEqual([]);
    expect(found("Invoice Rian")).toEqual([["Rian", "rian"]]);
  });

  it("takes the longest name: the matter, not the client in it", () => {
    expect(found("Where are we on the Bellhaven contract dispute?")).toEqual([["Bellhaven contract dispute", "m1"]]);
    expect(found("open 2026-0003")).toEqual([["2026-0003", "m3"]]);
    const [matter] = namesIn("the Bellhaven matter", NAMES, read());
    expect(matter).toMatchObject({ entry: { id: "m1" }, others: 1 });
    expect(namesIn("the Bellhaven matter", NAMES, read({ about: { matterId: "m2" } }))[0]!.entry.id).toBe("m2");
    expect(alsoCalled(NAMES, { kind: "matter", id: "m1", label: "Bellhaven contract dispute" }, "Bellhaven matter", {}).map((e) => e.id)).toEqual(["m2", "bell"]);
  });
});

describe("while typing", () => {
  it("waits until the word is finished, and while it could still be a longer name", () => {
    expect(typing("Email Priya")).toEqual([]);
    expect(typing("Email Priya ")).toEqual([]);
    expect(typing("Email Priya N")).toEqual([]);
    expect(typing("Email Priya a")).toEqual([["Priya", "priya"]]);
    expect(typing("Email Priya,")).toEqual([["Priya", "priya"]]);
    expect(typing("The Bellhaven con")).toEqual([]);
    expect(typing("The Bellhaven people")).toEqual([["Bellhaven", "bell"]]);
    expect(typing("The Bellhaven contract dispute ")).toEqual([["Bellhaven contract dispute", "m1"]]);
  });

  it("takes a name at the caret once the person pauses, never one the caret is inside", () => {
    const text = "Email Priya";
    expect(found(text, { caret: text.length })).toEqual([["Priya", "priya"]]);
    expect(found(text, { caret: 8 })).toEqual([]);
  });

  it("leaves words alone once the person has said they are only words", () => {
    expect(found("Email Priya and Sam", { dismissed: new Set(["priya"]) })).toEqual([["Sam", "sam"]]);
  });
});

describe("documents", () => {
  it("knows one after the, my or a reading verb, or by its whole title", () => {
    expect(docs("send her the demand letter")).toEqual([["demand letter", "demand"]]);
    expect(docs("Review the lease amendment")).toEqual([["lease amendment", "lease"]]);
    expect(docs("is the litigation hold still on")).toEqual([["litigation hold", "hold"]]);
    expect(docs("Research memo: notice and cure needs an update")).toEqual([["Research memo: notice and cure", "memo"]]);
    expect(docs("has the client seen due diligence request list yet")).toEqual([["due diligence request list", "diligence"]]);
    expect(docs("the Bellhaven lease amendment")).toEqual([["Bellhaven lease amendment", "lease"]]);
    expect(docs("read the coastline invoice-0419")).toEqual([["coastline invoice-0419", "file"]]);
  });

  it("knows a title of two words written as a name, and no other", () => {
    const exhibits = ["A", "B", "B, redacted", "C"].map((l): NameEntry => ({ kind: "document", id: `ex${l}`, name: `Exhibit ${l}`, detail: null }));
    const names = buildNames([...DOCS, ...exhibits]);
    const ids = (text: string) => documentsIn(text, names, read()).map((f) => f.entry.id);
    expect(ids("Is Exhibit B privileged?")).toEqual(["exB"]);
    expect(ids("Compare Exhibit A, Exhibit B and Exhibit C")).toEqual(["exA", "exB", "exC"]);
    expect(ids("What does Engagement Letter say")).toEqual(["engagement"]);
    expect(ids("Engagement letter for Ridgeway")).toEqual([]);
    expect(ids("Draft a new Engagement Letter")).toEqual([]);
    expect(ids("mark it exhibit b")).toEqual([]);
  });

  it("leaves a document that doesn't exist yet, or that could be two, as words", () => {
    for (const text of ["Draft a demand letter", "Draft the engagement letter for Ridgeway", "write a memo", "we need a lease", "the letter", "the due diligence is done", "the lease is long", "a new engagement letter"]) {
      expect([text, docs(text)]).toEqual([text, []]);
    }
    expect(docs("the letter", { about: { matterId: "m1" } })).toEqual([["letter", "demand"]]);
  });

  it("takes one word for the client's only one, and never for somebody else's", () => {
    const near = (clients: string[], matters: string[] = []) => ({ near: { clients: new Set(clients), matters: new Set(matters) } });
    // No client to go by: it could be anyone's.
    expect(docs("what does my memo say")).toEqual([]);
    expect(docs("is the amendment signed")).toEqual([]);
    expect(docs("what does my memo say", near(["bell"]))).toEqual([["memo", "memo"]]);
    expect(docs("is the amendment signed", near(["bell"]))).toEqual([["amendment", "lease"]]);
    expect(docs("is the amendment signed", near(["ridge"]))).toEqual([]);
    // An amendment isn't the lease.
    expect(docs("is the lease signed", near(["bell"]))).toEqual([]);
    // One is here already, so "the amendment" is that one.
    expect(docs("what does the amendment say", { ...near(["bell"]), held: ["Harbor Point.pdf"] })).toEqual([]);
    expect(docs("what does @amendment say")).toEqual([["@amendment", "lease"]]);
  });

  it("keeps to the client in view, and to the file that's attached", () => {
    const ridge = { near: { clients: new Set(["ridge"]), matters: new Set<string>() } };
    // Bellhaven's demand letter isn't Ridgeway's.
    expect(docs("read the demand letter", ridge)).toEqual([]);
    expect(docs("read the Bellhaven lease amendment", ridge)).toEqual([["Bellhaven lease amendment", "lease"]]);
    expect(docs("read Research memo: notice and cure", ridge)).toEqual([["Research memo: notice and cure", "memo"]]);
    expect(docs("read the demand letter", { held: ["Demand letter from Harbor Point.docx"] })).toEqual([]);
    expect(docs("compare it with the demand letter", { held: ["Harbor Point lease.pdf"] })).toEqual([["demand letter", "demand"]]);
  });

  it("offers the documents beside it", () => {
    expect(alsoCalled(NAMES, { kind: "document", id: "demand", label: "Demand letter to Coastline Freight" }, "demand letter", {}).map((e) => e.id)).toEqual(["memo", "engagement", "hold"]);
  });
});
