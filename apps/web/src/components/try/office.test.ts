import { describe, expect, it, vi } from "vitest";
import { loadShelves } from "@/components/site/cites/books";
import { judge, placeToOpen, plainText, type PrintedCase } from "@/components/site/cites/judge";
import { readBrief } from "@/components/site/cites/read";
import { dayCheckOf } from "@/lib/smart/day";
import { buildDemo } from "./data";
import { workday } from "./dates";
import { docText } from "./markup";
import { citeOf, composerNamesOf, conflictsFor, daysOf, documentOf, namesOf, ORDINARY_HERE } from "./office";

vi.mock("@/lib/db", () => ({}));
vi.mock("@/lib/member", () => ({}));
const { ordinaryIn, saysPrivileged } = await import("@/server/composer/names");

const DAYS = ["2026-12-22", "2026-12-26", "2027-01-01", "2027-07-05", "2028-02-29"];
const TODAY = DAYS[0]!;
const ZONE = "America/New_York";
const demo = buildDemo(TODAY);
const names = namesOf(demo);
const named = (name: string) => names.filter((e) => e.name === name);

describe("the names of the sample firm", () => {
  it("has an id of its own for every one", () => {
    const keys = names.map((e) => `${e.kind}:${e.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    // A chip is dropped from what's sent when its id is longer than this (lib/smart/sent.ts).
    for (const e of names) expect(e.id.length, e.id).toBeLessThanOrEqual(64);
  });

  it("knows the visitor, their colleagues, each client's contact and who is across the table", () => {
    expect(named("Dana Okafor")).toEqual([expect.objectContaining({ id: "dana", you: true, member: true, detail: "Partner" })]);
    expect(named("Jordan Pike")).toEqual([expect.objectContaining({ id: "bellhaven-contact", detail: "Chief Operating Officer · Bellhaven Marine Supply Inc.", clientId: "bellhaven" })]);
    expect(named("Gordon Teague")).toEqual([expect.objectContaining({ detail: "Opposing counsel · Bellhaven v. Coastline Freight", opposed: { role: "Opposing counsel", matter: "Bellhaven v. Coastline Freight" } })]);
    expect(named("Adil Hassan")).toEqual([expect.objectContaining({ opposed: { role: "Adverse party", matter: "Hassan parenting plan" } })]);
  });

  it("lists a client who speaks for themselves once, and an estate beside its representative", () => {
    expect(named("Elena Vasquez")).toEqual([expect.objectContaining({ kind: "client", id: "vasquez", individual: true })]);
    expect(named("Estate of Walter Greer")[0]).not.toHaveProperty("individual");
    expect(named("Helen Greer")).toEqual([expect.objectContaining({ kind: "person", clientId: "greer" })]);
  });

  it("knows which of its words are ordinary ones, as the server works them out", () => {
    expect([...ORDINARY_HERE].sort()).toEqual(ordinaryIn(names).sort());
    expect(composerNamesOf(demo, ZONE)).toMatchObject({ more: false, connected: [], invoices: true, timeZone: ZONE });
  });

  it("marks a document privileged when the server would", () => {
    for (const e of names) if (e.kind === "document") expect(e.privileged === true, e.name).toBe(saysPrivileged(docText(demo.docs.find((d) => d.id === e.id)!.body).trimStart().slice(0, 240)));
    expect(named("Research memo: notice and cure")[0]).toMatchObject({ privileged: true });
  });
});

describe("what a named document says", () => {
  it("gives its words and where each heading starts", () => {
    const lease = documentOf(demo, "pier4lease")!;
    expect(lease.title).toBe("Pier 4 lease (landlord’s draft)");
    expect(lease.words).toBeGreaterThan(100);
    const repairs = lease.parts.find((p) => /Repairs/.test(p.title))!;
    expect(lease.text.slice(repairs.from, repairs.to)).toContain("Tenant is responsible for all repairs");
    expect(documentOf(demo, "gone")).toBeNull();
  });
});

describe("whose day is full", () => {
  const on = (date: string, time: string, who: string[], minutes = 30) =>
    dayCheckOf(date, time, daysOf(demo, date, who, ZONE), { minutes, timeZone: ZONE, now: { date: TODAY, time: "08:00" }, you: "dana" });

  it("reads a colleague's day from the sample's calendar", () => {
    const consultation = demo.events.find((e) => e.id === "e13")!;
    expect(on(consultation.day, "16:00", ["dana", "priya"]).busy).toEqual({ name: "You", until: "16:30", away: false });
    expect(on(consultation.day, "16:30", ["dana", "priya"]).busy).toBeNull();
    const lunch = demo.events.find((e) => e.id === "e9")!;
    expect(on(lunch.day, "12:00", ["marcus"]).busy).toEqual({ name: "Marcus Lisle", until: "13:00", away: false });
  });

  it("holds nobody to a deadline, and gives every meeting somebody", () => {
    for (const e of demo.events) expect(e.who.length > 0, e.title).toBe(e.start !== null);
  });
});

describe("the conflict search", () => {
  const found = (name: string) => conflictsFor(demo, name).map((h) => [h.name, h.status ?? h.role, h.matter?.name ?? null]);

  it("finds a landlord the firm is already across from", () => {
    expect(found("Harbor Point Properties")).toEqual([
      ["Harbor Point Properties", "adverse_party", "Pier 4 warehouse lease"],
      ["Harbor & Pine Café LLC", "client", null],
    ]);
  });

  it("finds leads, past clients, contacts and lawyers", () => {
    expect(found("Marisol Dean")).toEqual([["Marisol Dean", "lead", null]]);
    expect(found("Northfield")).toEqual([["Northfield Bakery Co-op", "former", null]]);
    expect(found("Remy Sato")).toEqual([["Remy Sato", null, null]]);
    expect(found("Teague")).toEqual([
      ["Teague & Moss", "opposing_counsel", "Bellhaven v. Coastline Freight"],
      ["Gordon Teague", "opposing_counsel", "Bellhaven v. Coastline Freight"],
    ]);
  });

  it("isn't fooled by the words every company has, and finds nobody where there's nobody", () => {
    expect(found("Tidewater Holdings LLC")).toEqual([["Tidewater Robotics Inc.", "client", null]]);
    expect(found("Zimmer Aluminum")).toEqual([]);
    expect(found("x")).toEqual([]);
  });
});

describe("the cases it knows", () => {
  /** What the public case law library lists for each of these pages (static.case.law, read 2026-12-24). */
  const printed = (name: string, first: number, last: number, year: number, court: string): PrintedCase => ({ name, full: name, first, last, year, court, also: [] });
  const VOLUMES: Record<string, PrintedCase[]> = {
    "U.S./550": [printed("Bell Atlantic Corp. v. Twombly", 544, 597, 2007, "U.S.")],
    "U.S./556": [printed("Ashcroft v. Iqbal", 662, 700, 2009, "U.S.")],
    "F.3d/512": [printed("Roe-Midgett v. CC Services, Inc.", 865, 876, 2008, "7th Cir."), printed("Richman v. Sheahan", 876, 886, 2008, "7th Cir.")],
    "F.3d/267": [printed("Alternative Energy, Inc. v. St. Paul Fire & Marine Insurance", 30, 36, 2001, "1st Cir.")],
    "F.2d/987": [printed("Watterson v. Page", 1, 10, 1993, "1st Cir.")],
  };

  it.each([
    "Bell Atlantic Corp. v. Twombly, 550 U.S. 544, 570 (2007)",
    "Ashcroft v. Iqbal, 556 U.S. 662, 678 (2009)",
    "Harlow Marine Co. v. Pine Ridge Supply, 512 F.3d 881, 884 (1st Cir. 2008)",
    "Alternative Energy, Inc. v. St. Paul Fire & Marine Ins. Co., 267 F.3d 30, 33 (1st Cir. 2001)",
    "Watterson v. Page, 987 F.2d 1, 3 (1st Cir. 1993)",
  ])("says of %s what the product's look-up says", async (cite) => {
    const [read] = readBrief(cite, await loadShelves());
    const place = placeToOpen(read!)!;
    const finding = judge(read!, { cases: VOLUMES[`${place.book.abbr}/${place.volume}`]!, complete: true }, new Date("2026-12-24T12:00:00Z"));
    const said = citeOf(cite);
    expect(said.said).toBe(plainText(finding.said));
    expect(said.note).toBe(finding.notes.map(plainText).join(" ") || null);
    expect(said.state).toBe(finding.mark === "right" ? "ok" : finding.mark === "wrong" ? "problem" : "other");
    expect(said.link).toEqual(finding.link);
  });

  it("says of any other that the visitor's own firm would look it up", () => {
    expect(citeOf("Roe v. Wade, 410 U.S. 113 (1973)")).toMatchObject({ state: null, link: { href: "/citation-checker" } });
    expect(citeOf("In re Whatever, 987 F.2d 12 (1st Cir. 1993)")).toMatchObject({ state: null });
  });
});

it.each(DAYS)("keeps 4:30 on the next working day free for Dana and Priya on %s, as the example asks", (today) => {
  const d = buildDemo(today);
  const date = workday(today, 1);
  const check = dayCheckOf(date, "16:30", daysOf(d, date, ["dana", "priya"], ZONE), { minutes: 30, timeZone: ZONE, now: { date: today, time: "08:00" }, you: "dana" });
  expect(check.busy).toBeNull();
});
