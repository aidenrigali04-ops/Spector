import { describe, expect, it } from "vitest";
import { PRODUCT_PAGES } from "@/components/site/product/pages";
import { answerFor, checkNow, holderOf, isNote, nextOf, questionAbout, quotesIn, RECORDED, recorded, type Recorded } from "./answers";
import { CASE_FILE } from "./data/case-file";
import { buildDemo } from "./data";
import { AGREEMENT_TEMPLATES, CLAUSES, TEMPLATES } from "./data/templates";
import { TEAM } from "./data/people";
import { isHoliday, longDate, weekday } from "./dates";
import { docText, fill, replaceText, toDoc } from "./markup";
import { asTyped } from "./sentence";
import type { Asked, Demo } from "./types";

/** Ordinary days, a weekend, Christmas week and a leap day: the sample is dated from whichever the visitor is on. */
const DAYS = ["2026-12-22", "2026-12-26", "2027-01-01", "2027-07-05", "2028-02-29"];
const NUMBERS = /[$€]?\d+(?:,\d{3})*(?:\.\d+)?/g;
const demo = buildDemo(DAYS[0]!);
const text = (id: string, d = demo) => docText(d.docs.find((x) => x.id === id)!.body);
const readBy = (r: Recorded) => [...r.reads, ...(r.file ? [CASE_FILE.doc] : [])];
const kept = (...ids: string[]) => ids.map((id) => ({ id, name: demo.docs.find((x) => x.id === id)!.title, part: null }));
/** What the sample says to these words: a recorded answer's id, or the note's text. */
const said = (a: Asked, d = demo) => {
  const found = answerFor(a, d);
  return isNote(found) ? found.text : found.id;
};
const noted = (a: Asked, d = demo) => {
  const found = answerFor(a, d);
  if (!isNote(found)) throw new Error(`answered with ${found.id}`);
  return found;
};
/** The document with some of its words changed, as the visitor would. */
const edited = (id: string, find: string, replace: string, d: Demo = demo): Demo => ({ ...d, docs: d.docs.map((x) => (x.id === id ? { ...x, body: replaceText(x.body, find, replace)! } : x)) });

describe("the recorded answers", () => {
  it("quote only what their own documents say", () => {
    for (const r of RECORDED) {
      if (r.reply.form !== "answer") continue;
      for (const quote of quotesIn(r.reply.answer)) {
        expect(readBy(r).some((id) => text(id).includes(quote)), `${r.id}: ${quote}`).toBe(true);
        expect(text(holderOf(r, quote, demo))).toContain(quote);
      }
    }
  });

  it("say no number their documents don't, but for the few worked out from them", () => {
    const worked: Record<string, string[]> = { board: ["$4", "$4,000,000"], terms: ["$20"] };
    for (const r of RECORDED) {
      if (r.reply.form !== "answer") continue;
      const { bottomLine, why, missing, nextStep } = r.reply.answer;
      const held = readBy(r).map((id) => text(id)).join("\n");
      for (const n of [bottomLine, ...why.map((w) => w.point), ...missing.map((m) => m.flag), nextStep].join("\n").replace(/\bQuestion \d\b/g, "").match(NUMBERS) ?? []) {
        if (r.id === "research") continue;
        expect(held.includes(n) || worked[r.id]?.includes(n), `${r.id}: ${n}`).toBe(true);
      }
    }
  });

  it("keep to the shape the product answers in", () => {
    for (const r of RECORDED) {
      if (r.reply.form !== "answer") continue;
      const { why, missing, bottomLine, nextStep } = r.reply.answer;
      expect(why.length > 0 && why.length <= 3, r.id).toBe(true);
      expect(missing.length <= 3, r.id).toBe(true);
      expect(bottomLine.length, r.id).toBeLessThan(150);
      expect(JSON.stringify([bottomLine, why, missing, nextStep]), r.id).not.toMatch(/ [–—] |\bour (?:notes|calendar)\b|in Docs|in Agreements/);
    }
  });

  it("give every case they quote its place in the books", () => {
    for (const r of RECORDED) {
      if (r.reply.form !== "answer") continue;
      const { answer, cases = [] } = r.reply;
      const cited = [...answer.why, ...answer.missing].flatMap(({ source }) => (source.kind === "case" ? [source.citation] : []));
      expect(cases.map((c) => c.citation)).toEqual([...new Set(cited)]);
      for (const c of cases) expect(c.citation).toContain(`${c.name}, ${c.at[1]} ${c.at[0]} ${c.at[2]}, ${c.page}`);
    }
  });
});

describe("the emails and letters", () => {
  const texts = RECORDED.flatMap((r) => (r.reply.form === "text" ? [{ r, write: r.reply.write }] : []));

  it.each(DAYS)("take every number and name from their document on %s", (today) => {
    const d = buildDemo(today);
    const people = [...TEAM.map((m) => m.name), ...d.clients.flatMap((c) => [c.name, c.contact]), ...d.matters.flatMap((m) => m.other.flatMap((o) => o.name.split(", ")))];
    for (const { r, write } of texts) {
      const words = write(d);
      const held = [...readBy(r).map((id) => text(id, d)), r.ask, longDate(today)].join("\n");
      expect(words, r.id).not.toMatch(/undefined|Invalid|\{\{/);
      for (const n of words.replace(/^\d\. /gm, "").match(NUMBERS) ?? []) expect(held, `${r.id}: ${n}`).toContain(n);
      for (const name of people) if (words.includes(name)) expect(held, `${r.id}: ${name}`).toContain(name);
    }
  });

  it("follow the writer's rules: no dashes, no markdown, and a word about every blank", () => {
    for (const { r, write } of texts) {
      const words = write(demo);
      expect(words, r.id).not.toMatch(/[–—*#]|^\s*[-•]/m);
      const after = words.split("\n\n").at(-1)!;
      if (/\[/.test(words)) expect(after, r.id).toMatch(/\b(?:name|address|send)\b/);
      if (r.ask.startsWith("Email")) expect(words, r.id).toMatch(/^Subject: \S.*\n\n(?:Hi|Dear) \S+,\n/);
    }
  });

  it("tell no one across from a client anything but the ask", () => {
    for (const id of ["leasereply", "nonrenew"]) {
      const { write } = texts.find((x) => x.r.id === id)!;
      expect(write(demo)).not.toMatch(/\b(?:risk|weak|strategy|sue|lawsuit|corro)/i);
    }
  });
});

describe("which answer a question gets", () => {
  it("is its own, read the way the question box reads it", () => {
    for (const r of RECORDED) expect(said(asTyped(r.ask, demo, [], r.file)), r.ask).toBe(r.id);
  });

  it("is still its own after any answer that offers it", () => {
    for (const r of RECORDED) {
      const before = asTyped(r.ask, demo, [], r.file);
      for (const next of nextOf(r.next, new Set([r.id]))) {
        // A check leaves nothing behind; a question leaves what it read, and the PDF.
        const a = asTyped(next.ask, demo, before.reads, before.file === true || next.file === true);
        expect(said(a), `${r.id}, then ${next.ask}`).toBe(next.id);
      }
    }
  });

  it("waits on every document's own page, whatever the visitor calls the document", () => {
    for (const { id } of demo.docs) {
      const question = questionAbout(id);
      // The PDF's page asks the opening question.
      expect(question === null, id).toBe(id === CASE_FILE.doc);
      if (question) expect(said(asTyped(question, demo, kept(id))), id).toBe(recorded(said(asTyped(question, demo)))!.id);
    }
    const renamed = { ...demo, docs: demo.docs.map((x) => (x.id === "pier4lease" ? { ...x, title: "Old lease" } : x)) };
    expect(said(asTyped(questionAbout("pier4lease")!, renamed, [{ id: "pier4lease", name: "Old lease", part: null }]), renamed)).toBe("lease");
  });

  it("offers three questions this chat hasn't had", () => {
    for (const r of RECORDED) {
      for (const id of r.next) expect(recorded(id), `${r.id} → ${id}`).not.toBeNull();
      const next = nextOf(r.next, new Set([r.id])).map((x) => x.id);
      expect(next, r.id).toHaveLength(3);
      expect(next).not.toContain(r.id);
      expect(nextOf(r.next, new Set([r.id, next[0]!])).map((x) => x.id)).not.toContain(next[0]);
    }
  });

  it.each([
    ["What are the risks in the Pier 4 lease?", [], false, "lease"],
    ["Can they raise the rent?", ["pier4lease"], false, "lease"],
    ["Draft a letter about repairs", ["pier4lease"], false, "leasereply"],
    ["Summarize the term sheet", [], false, "terms"],
    ["Summarize this motion", [], true, "motionalone"],
    ["Summarize this motion", ["supply"], true, "motion"],
    ["What about lot numbers?", ["supply"], true, "lots"],
    ["Is the declaration allowed?", ["supply"], true, "declaration"],
    ["Is the cap a real problem?", ["supply"], true, "cap"],
    ["When does it renew?", ["supply"], true, "renew"],
    ["Review the supply agreement", ["supply"], true, "supplyreview"],
    ["Review the Pier 4 lease for risks", ["supply"], true, "lease"],
    ["What does our opposition brief miss?", [], true, "gaps"],
  ] as const)("knows “%s” with %j held (PDF: %s)", (question, ids, file, id) => {
    expect(said(asTyped(question, demo, kept(...ids), file))).toBe(id);
  });
});

describe("a question with no recorded answer", () => {
  it.each([
    ["What’s due in the next two weeks?", "/try/calendar"],
    ["Who hasn’t paid us?", "/try/invoices"],
    ["Which agreements are waiting on someone?", "/try/agreements"],
    ["What did Jordan Pike say about settling?", "/try/meetings"],
    ["Is my data private?", PRODUCT_PAGES.security.path],
    ["How much does it cost?", "/pricing"],
    ["Who is Jordan Pike?", "/try/clients/bellhaven"],
    ["Who is Gordon Teague?", "/try/matters/coastline"],
    ["Tell me about Bellhaven v. Coastline Freight", "/try/matters/coastline"],
  ])("“%s” is told where the chat can't look: %s", (question, href) => {
    expect(noted(asTyped(question, demo)).link?.href).toBe(href);
  });

  it("asks for a document when none came with it, and offers the nearest questions", () => {
    const note = noted(asTyped("What are the risks in the lease?", demo));
    expect(note.text).toContain("Type @ to name one");
    expect(note.near[0]).toBe("lease");
    // It may just as well be a question of their own.
    expect(note.signUp).toBe(true);
  });

  it("never makes one up: it says so, and offers the trial with the question", () => {
    for (const a of [asTyped("How do I bake bread?", demo), asTyped("Who is the judge?", demo, kept("supply"), true), asTyped("Email Tess Albright about the closing checklist", demo), asTyped("Research whether a 2-year non-solicit holds up", demo)]) {
      const note = noted(a);
      expect(note.text).toMatch(/in this sample|This sample has/);
      expect(note.signUp).toBe(true);
      expect(nextOf(note.near, new Set()).length).toBeGreaterThan(0);
    }
  });
});

describe("the citation check", () => {
  const check = recorded("cites")!.reply;
  if (check.form !== "check") throw new Error("not a check");
  const [harlow, iqbal] = check.rows;

  it("checks what the brief cites, and no other document cites a case", () => {
    expect(checkNow(check, demo)).toEqual({ lead: "1 of 3 citations verified. 2 need attention.", rows: [...check.rows] });
    for (const x of demo.docs) if (x.id !== "opposition") expect(said({ question: "Check the citations", check: x.id })).toBe(`${x.title} cites no cases, so there is nothing to check in it.`);
  });

  it("reads the brief as the visitor has changed it", () => {
    const quoted = edited("opposition", iqbal!.wrote!, "threadbare recitals of the elements of a cause of action, supported by mere conclusory statements");
    expect(checkNow(check, quoted)?.lead).toBe("2 of 3 citations verified. 1 needs attention.");
    const clean = edited("opposition", ` ${harlow!.cite}.`, "", quoted);
    expect(checkNow(check, clean)?.lead).toBe("2 of 2 citations verified.");
    expect(said({ question: "Check the citations", check: "opposition" }, clean)).toBe("cites");
    // Words it has no record of: it can't check them, and says so.
    const other = edited("opposition", "556 U.S. 662", "556 U.S. 663");
    expect(noted({ question: "Check the citations", check: "opposition" }, other).text).toContain("has changed since");
  });

  it("points anyone with a case of their own at the free checker", () => {
    expect(noted({ question: "Smith v. Jones, 1 U.S. 1 (1800)", check: null }).link?.href).toBe("/citation-checker");
  });
});

describe("a document the visitor has changed", () => {
  it("isn't answered from its old words", () => {
    const d = edited("pier4lease", "by any amount it considers reasonable", "by no more than three percent");
    expect(noted(asTyped("Review the Pier 4 lease for risks", d), d).text).toContain("has changed since this answer was written");
    expect(noted(asTyped("Draft a letter to Harbor Point about repairs in the Pier 4 lease", d), d).text).toContain("has changed since");
    // A change somewhere else leaves the quotes standing.
    expect(said(asTyped("Review the Pier 4 lease for risks", demo), edited("pier4lease", "$2,000,000", "$3,000,000"))).toBe("lease");
  });
});

describe.each(DAYS)("the sample firm on %s", (today) => {
  const d = buildDemo(today);
  const has = (list: { id: string }[], id: string | null) => id === null || list.some((x) => x.id === id);

  it("points only at records it holds, each with its own id", () => {
    for (const list of [d.clients, d.matters, d.docs, d.agreements, d.invoices, d.events, d.time, d.meetings, d.channels]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    }
    for (const m of d.matters) expect(has(d.clients, m.client), m.id).toBe(true);
    for (const x of [...d.docs, ...d.agreements, ...d.invoices, ...d.meetings]) {
      expect(has(d.clients, x.client) && has(d.matters, x.matter), x.id).toBe(true);
      if (x.matter) expect(d.matters.find((m) => m.id === x.matter)!.client, x.id).toBe(x.client);
    }
    for (const x of [...d.events, ...d.time, ...d.channels]) expect(has(d.matters, x.matter), x.id).toBe(true);
    for (const id of [...d.events.flatMap((e) => e.who), ...d.time.map((t) => t.by)]) expect(has(TEAM, id), id).toBe(true);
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
