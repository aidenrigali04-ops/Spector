import { describe, expect, it } from "vitest";
import { answerFor, RECORDED, recorded, STARTERS } from "./answers";
import { CASE_FILE } from "./data/case-file";
import { buildDemo } from "./data";
import { AGREEMENT_TEMPLATES, CLAUSES, TEMPLATES } from "./data/templates";
import { isHoliday, weekday } from "./dates";
import { docText, fill, toDoc } from "./markup";

/** Ordinary days, a weekend, Christmas week and a leap day: the sample is dated from whichever the visitor is on. */
const DAYS = ["2026-12-22", "2026-12-26", "2027-01-01", "2027-07-05", "2028-02-29"];
const demo = buildDemo(DAYS[0]!);
const text = (id: string) => docText(demo.docs.find((d) => d.id === id)!.body);

describe("the recorded answers", () => {
  it("quotes only what its document says", () => {
    for (const r of RECORDED) {
      if (r.reply.kind !== "answer") continue;
      const words = text(r.reply.doc);
      for (const { source } of [...r.reply.answer.why, ...r.reply.answer.missing]) {
        if (source.kind === "document") expect(words, r.id).toContain(source.quote);
      }
    }
  });

  it("checks citations the brief really makes", () => {
    for (const r of RECORDED) {
      if (r.reply.kind !== "check") continue;
      const words = text(r.reply.doc);
      for (const row of r.reply.rows) {
        expect(words).toContain(row.cite.split(",")[0]);
        if (row.wrote) expect(words.toLowerCase()).toContain(row.wrote.toLowerCase());
      }
    }
  });

  it("gives each question its own answer, and offers only questions it has", () => {
    for (const r of RECORDED) {
      expect(answerFor(r.ask)?.id).toBe(r.id);
      for (const n of r.next) expect(recorded(n), `${r.id} → ${n}`).not.toBeNull();
    }
    for (const s of STARTERS) expect(recorded(s)).not.toBeNull();
    expect(answerFor(CASE_FILE.prompt)?.id).toBe("motion");
    expect(answerFor("How do I bake bread?")).toBeNull();
  });

  it("makes drafts, agreements and lists from the sample", () => {
    for (const r of RECORDED) {
      if (r.reply.kind === "doc") expect(docText(r.reply.make(demo).body)).not.toMatch(/\{\{|\bundefined\b/);
      if (r.reply.kind === "agreement") {
        const a = r.reply.make(demo);
        expect(demo.clients.some((c) => c.id === a.client)).toBe(true);
        expect(fill(a.body, a.terms)).not.toMatch(/\{\{|\[|undefined/);
      }
      if (r.reply.kind === "list") expect(r.reply.list(demo).rows.length, r.id).toBeGreaterThan(0);
    }
  });
});

describe.each(DAYS)("the sample firm on %s", (today) => {
  const d = buildDemo(today);
  const has = (list: { id: string }[], id: string | null) => id === null || list.some((x) => x.id === id);

  it("points only at records it holds, each with its own id", () => {
    for (const list of [d.clients, d.matters, d.docs, d.agreements, d.invoices, d.events, d.meetings, d.channels]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    }
    for (const m of d.matters) expect(has(d.clients, m.client), m.id).toBe(true);
    for (const x of [...d.docs, ...d.agreements, ...d.invoices, ...d.meetings]) {
      expect(has(d.clients, x.client) && has(d.matters, x.matter), x.id).toBe(true);
      if (x.matter) expect(d.matters.find((m) => m.id === x.matter)!.client, x.id).toBe(x.client);
    }
    for (const x of [...d.events, ...d.channels]) expect(has(d.matters, x.matter), x.id).toBe(true);
    for (const m of d.channels.flatMap((c) => c.messages)) if (m.link) expect(has(d[m.link.kind], m.link.id), m.id).toBe(true);
    for (const id of Object.keys(d.trust)) expect(has(d.clients, id), id).toBe(true);
  });

  it("anchors every comment and suggested edit to words in its document", () => {
    for (const x of d.docs) {
      const words = docText(x.body);
      for (const c of x.comments) expect(words, x.id).toContain(c.quote);
      for (const s of x.suggestions) expect(words, x.id).toContain(s.find);
      expect(words, x.id).not.toMatch(/\{\{|undefined|Invalid/);
      expect(x.updated <= today, x.id).toBe(true);
    }
  });

  it("puts no deadline or hearing on a weekend or a federal holiday", () => {
    for (const e of d.events) {
      if (e.day === today || (e.kind !== "Deadline" && e.kind !== "Hearing")) continue;
      expect([0, 6].includes(weekday(e.day)) || isHoliday(e.day), `${e.title} ${e.day}`).toBe(false);
    }
  });

  it("fills every agreement that has been sent", () => {
    for (const a of d.agreements) {
      const t = fill(a.body, a.terms);
      if (a.status !== "draft") expect(t, a.id).not.toMatch(/\[[A-Z]/);
      expect(t, a.id).not.toMatch(/\{\{|undefined|\.\.(?!\.)/);
    }
  });
});

describe("dates and templates", () => {
  it("knows the federal holidays and the days they're observed", () => {
    for (const x of ["2026-12-25", "2027-01-01", "2026-11-26", "2026-07-03", "2027-07-05", "2027-01-18", "2027-05-31", "2026-09-07", "2027-12-24"]) expect(isHoliday(x), x).toBe(true);
    for (const x of ["2026-12-24", "2026-12-22", "2026-11-19", "2027-05-24"]) expect(isHoliday(x), x).toBe(false);
  });

  it("holds templates and clauses that read as documents", () => {
    for (const t of [...TEMPLATES, ...AGREEMENT_TEMPLATES]) expect(toDoc(t.body).content!.length, t.id).toBeGreaterThan(3);
    expect(CLAUSES.length).toBeGreaterThan(8);
  });
});
