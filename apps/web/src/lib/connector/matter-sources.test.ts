import { describe, expect, it, vi } from "vitest";
import type { ScopedRead } from "@spector/core";
import type { FactRow, MatterName, RecordPageHit } from "@spector/db";
import { memberContext, sampleContext, sampleMatterSource, SAMPLE_MATTER_ID } from "./matter-sources";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => null }));

const AT = "2026-12-28T12:00:00.000Z";
const MATTER: MatterName = { id: "m1", name: "Bellhaven v. Coastline Freight", number: "2026-0014", clientName: "Bellhaven Marine", status: "open", practiceArea: "Litigation", jurisdiction: "D. Me." };
const row = (value: Record<string, unknown>) => ({ source: { kind: "doc" as const, id: "x", href: null }, revision: "1", value });
const ok = (rows: Record<string, unknown>[], more = false) => ({ status: "ok" as const, rows: rows.map(row), nextCursor: more ? "c" : null, truncated: false, retrievedAt: AT });
const READ: Exclude<ScopedRead, { status: "not_found" }> = {
  status: "partial",
  scope: { kind: "matter", clientId: "c1", matterId: "m1" },
  retrievedAt: AT,
  gaps: [{ reader: "agreements", reason: "failed" }],
  sections: {
    activity: ok([{ kind: "call", title: null, body: "Coastline never answered the demand.", occurredAt: "2026-12-27T15:00:00Z" }]),
    calendar: ok([
      { busyOnly: true, memberName: "Sam" },
      { busyOnly: false, kind: "hearing", title: "Scheduling conference", startsAt: "2027-01-06T01:30:00Z", timeZone: "America/New_York", location: "Courtroom 2", doneAt: null, recurrence: null },
      { busyOnly: false, kind: "deadline", title: "Answer filed", startDate: "2026-12-29", doneAt: "2026-12-28T10:00:00Z", recurrence: null },
      { busyOnly: false, kind: "deadline", title: "Opposition due", startDate: "2026-12-31", doneAt: null, recurrence: null },
    ]),
    agreements: { status: "unavailable", reason: "failed", retrievedAt: AT },
    records: ok([{ name: "Invoices.pdf", kind: "billing", pageCount: 12, documentDate: "2026-09-01", status: "ready" }]),
    docs: ok([{ title: "Opposition brief", ownerName: "Dana Okafor", updatedAt: "2026-12-26T10:00:00Z" }], true),
  },
};
const FACT = { label: "Crates delivered", value: "340", classification: "client_reported", sourceQuote: null, approvedByName: "Dana Okafor" } as FactRow;
const HIT = { fileName: "Invoices.pdf", pageNo: 3, text: "Payment is due net 30 days." } as RecordPageHit;

describe("a member's matter as context", () => {
  const c = memberContext(MATTER, READ, [FACT], [HIT]);
  it("carries the matter, its approved facts with how each is classed, and the record pages found", () => {
    expect(c.sample).toBe(false);
    expect(c.matter).toMatchObject({ name: "Bellhaven v. Coastline Freight", number: "2026-0014", clientName: "Bellhaven Marine", jurisdiction: "D. Me." });
    expect(c.facts).toEqual([{ label: "Crates delivered", value: "340", source: "client reported; approved by Dana Okafor" }]);
    expect(c.passages).toEqual([{ file: "Invoices.pdf", page: 3, text: "Payment is due net 30 days." }]);
  });
  it("marks a page that a person typed in, and no other", () => {
    expect(memberContext(MATTER, READ, [], [HIT, { ...HIT, pageNo: 4, quality: "typed" }]).passages.map((p) => p.typed)).toEqual([undefined, true]);
  });
  it("lists documents and records by title, dates soonest first without busy blocks, and notes", () => {
    expect(c.documents).toEqual([
      { title: "Opposition brief", detail: "document, by Dana Okafor, updated 2026-12-26" },
      { title: "Invoices.pdf", detail: "record, billing, 12 pages, dated 2026-09-01" },
    ]);
    expect(c.dates).toEqual([
      { on: "2026-12-31", title: "Opposition due", kind: "deadline", note: null },
      { on: "2027-01-05", title: "Scheduling conference", kind: "hearing", note: "20:30 America/New_York, Courtroom 2" },
    ]);
    expect(c.notes).toEqual([{ on: "2026-12-27", title: "call", text: "Coastline never answered the demand." }]);
  });
  it("names every reader that failed or was cut short, and what this tool does not read", () => {
    expect(c.gaps).toContain("Agreements: could not be read right now.");
    expect(c.gaps).toContain("Documents: there are more than the 1 listed here.");
    expect(c.gaps.some((g) => g.startsWith("Parties and opposing counsel"))).toBe(true);
    expect(c.gaps.some((g) => g.startsWith("Meeting notes"))).toBe(true);
    const down = memberContext(MATTER, READ, null, null);
    expect(down.gaps).toContain("Fact sheet: could not be read right now.");
    expect(down.gaps).toContain("The record: could not be searched right now.");
  });
  it("lists forty facts at most and says how many there are", () => {
    const many = memberContext(MATTER, READ, Array.from({ length: 55 }, () => FACT), []);
    expect(many.facts).toHaveLength(40);
    expect(many.gaps).toContain("Fact sheet: there are 55 facts; the first 40 are listed here.");
  });
});

describe("the sample matter", () => {
  const TODAY = "2026-12-28";
  it("is the Coastline matter, marked as a sample, with its parties, papers, dates ahead and notes", () => {
    const c = sampleContext(TODAY, null)!;
    expect(c.sample).toBe(true);
    expect(c.matter).toMatchObject({ id: SAMPLE_MATTER_ID, name: "Bellhaven v. Coastline Freight", practiceArea: "Litigation" });
    expect(c.matter.summary).toContain("340 crates");
    expect(c.parties.map((p) => p.role)).toEqual(["Client", "Defendant", "Opposing counsel"]);
    expect(c.documents.map((d) => d.title)).toContain("Supply agreement with Coastline Freight");
    expect(c.dates.length).toBeGreaterThan(0);
    expect(c.dates.every((d) => d.on >= TODAY)).toBe(true);
    expect(c.dates.map((d) => d.title)).toContain("Opposition to motion to dismiss due");
    expect(c.notes.some((n) => n.text.includes("Coastline never answered the demand email"))).toBe(true);
    expect(c.passages).toEqual([]);
    expect(c.agreements[0]!.terms).toContain("Fee.Retainer: $10,000");
    expect(c.agreements[0]!.terms.some((t) => t.startsWith("Firm.") || t.startsWith("Date."))).toBe(false);
  });
  it("never reads what a note's writer keeps from everyone else", () => {
    expect(JSON.stringify(sampleContext(TODAY, "settlement offer lost orders"))).not.toContain("undersell");
  });
  it("gives the passages of its documents that bear on a question, with the document they are in", () => {
    const c = sampleContext(TODAY, "What does the supply agreement say about notice of defects?")!;
    expect(c.passages.length).toBeGreaterThan(0);
    expect(c.passages.length).toBeLessThanOrEqual(5);
    const titles = c.documents.map((d) => d.title);
    expect(c.passages.every((p) => titles.includes(p.file) && p.page >= 1 && p.text.length > 0)).toBe(true);
  });
  it("is the only matter a demo link can list or read", async () => {
    const s = sampleMatterSource(() => TODAY);
    expect((await s.list()).map((m) => m.id)).toEqual([SAMPLE_MATTER_ID]);
    expect(await s.read("pier4", null)).toBeNull();
    expect((await s.read(SAMPLE_MATTER_ID, null))?.sample).toBe(true);
  });
});
