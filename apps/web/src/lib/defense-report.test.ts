import { describe, expect, it } from "vitest";
import type { CitationView } from "@spector/core";
import { answerRecordPages, answerWork, buildDefenseReport, defenseReportText, reportCitations, reportCitationsCsv, storedAnswer, type DefenseFact, type PagesNow } from "./defense-report";

const SPAN = { matterId: "m1", fileId: "f1", fileName: "ER notes.pdf", page: 4, start: 10, end: 52, quality: "ok", revision: 1 };
const citation = (badge: CitationView["badge"]): CitationView => ({ id: "c1", rawText: "Smith v. Jones, 1 F.4th 1", checks: {}, badge });

const content = (over: Record<string, unknown> = {}) => ({
  kind: "answer",
  final: true,
  answer: {
    bottomLine: "The client was seen the same day.",
    why: [
      { point: "The ER note records the visit.", source: { kind: "record", recordRef: "r1", quote: "patient seen in the emergency department", span: SPAN } },
      { point: "The case allows it.", source: { kind: "case", citation: "Smith v. Jones, 1 F.4th 1", quote: null } },
      { point: "The date is agreed.", source: { kind: "fact", factId: "fact-1" } },
    ],
    missing: [{ flag: "No imaging report.", severity: "high", source: { kind: "none" } }],
    nextStep: "Request the imaging report.",
    notInRecord: false,
  },
  sources: [{ type: "source", item: "why", index: 1, citation: citation("verified"), quote: null }],
  ...over,
});

const input = (c: unknown, work: { purpose: string }[] = [{ purpose: "route" }, { purpose: "compose" }, { purpose: "compose" }]) => ({
  question: "When was the client first seen?",
  matterName: "Rivera v. Acme",
  askedAt: "2026-12-13T10:00:00.000Z",
  timeZone: "America/New_York",
  content: c,
  facts: [{ id: "fact-1", label: "Incident date", value: "2026-03-02", approvedByName: "Dana", createdAt: "2026-12-01T09:00:00.000Z", updatedAt: null, versionId: "v1", classification: "verified", retired: false, versions: [{ id: "v1", label: "Incident date", value: "2026-03-02", classification: "verified", cause: "classified", byName: "Dana", at: "2026-12-01T09:00:00.000Z" }] }] as DefenseFact[] | null,
  work,
  origin: "https://spector.example",
});

describe("the Defense Report", () => {
  it("gives each statement its source, status and reason, never better than what was checked", () => {
    const r = buildDefenseReport(input(content()))!;
    const by = (text: string) => r.statements.find((s) => s.text === text)!;
    expect(by("The ER note records the visit.")).toMatchObject({
      status: "Needs review",
      source: { label: "ER notes.pdf, p. 4", href: "https://spector.example/matters/m1/records/f1?p=4&s=10-52&r=1#passage" },
    });
    expect(by("The case allows it.").status).toBe("Verified");
    expect(by("The date is agreed.")).toMatchObject({ status: "Verified", approval: "Marked verified by Dana on 2026-12-01" });
    expect(by("No imaging report.")).toMatchObject({ status: "Unverified", source: null });
    // The bottom line is as strong as its weakest reason: a record quote whose support isn't checked.
    expect(by("The client was seen the same day.").status).toBe("Needs review");
    expect(r.nextStep).toBe("Request the imaging report.");
    expect(r.aiUsed).toEqual([
      { label: "Reading the question", calls: 1 },
      { label: "Writing an answer", calls: 2 },
    ]);
  });

  it("takes a placed record quote's status from its support review", () => {
    const withSupport = (outcome: string, reason: string) =>
      buildDefenseReport(
        input(
          content({
            sources: [
              { type: "source", item: "why", index: 0, citation: null, quote: null, support: { kind: "proposition_support", outcome, performedBy: "auditor_model", reason } },
            ],
          }),
        ),
      )!.statements.find((s) => s.text === "The ER note records the visit.")!;
    expect(withSupport("pass", "An independent reviewer confirmed the source supports this.")).toMatchObject({
      status: "Verified",
      reason: "The quote is on this page word for word, found in code. An independent reviewer confirmed the source supports this.",
    });
    expect(withSupport("fail", "The cited source does not support this: wrong date.")).toMatchObject({ status: "Fails", reason: "The cited source does not support this: wrong date." });
    expect(withSupport("uncertain", "Reviewers disagreed.")).toMatchObject({ status: "Needs review", reason: "Reviewers disagreed." });
  });

  it("fails a case that wasn't found and leaves an unfinished check Unverified", () => {
    const failed = buildDefenseReport(input(content({ sources: [{ type: "source", item: "why", index: 1, citation: citation("unverified"), quote: null }] })))!;
    expect(failed.statements.find((s) => s.section === "Why" && s.text === "The case allows it.")?.status).toBe("Fails");
    expect(failed.statements[0]!.status).toBe("Fails");
    const unfinished = buildDefenseReport(input(content({ sources: [], final: false })))!;
    expect(unfinished.statements.find((s) => s.text === "The case allows it.")?.status).toBe("Unverified");
    expect(unfinished.notes.join(" ")).toMatch(/had not finished/);
  });

  it("treats a record quote code couldn't place, a removed fact and a general answer as Unverified", () => {
    const c = content();
    (c.answer.why[0]!.source as { span: unknown }).span = null;
    const r = buildDefenseReport({ ...input(c), facts: [] })!;
    expect(r.statements.filter((s) => s.section === "Why").map((s) => s.status)).toEqual(["Unverified", "Verified", "Unverified"]);
    const general = buildDefenseReport(
      input({ kind: "answer", final: true, sources: [], answer: { kind: "general", text: "Hello", general: true, citations: [], quotes: [] } }, []),
    )!;
    expect(general.statements).toMatchObject([{ section: "Answer", status: "Unverified" }]);
    expect(general.notes.join(" ")).toMatch(/general knowledge/);
    expect(general.notes.join(" ")).toMatch(/No AI calls/);
  });

  it("a text written from documents is Unverified too, and names them, not general knowledge", () => {
    const answer = { kind: "general", text: "Dear Marcus,", general: true, citations: [], quotes: [], writtenFrom: ["Lease amendment", "Demand letter"] };
    const written = buildDefenseReport(input({ kind: "answer", final: true, sources: [], answer }))!;
    expect(written.statements).toMatchObject([{ section: "Answer", text: "Dear Marcus,", status: "Unverified", reason: "Written from Lease amendment and Demand letter, not checked against them." }]);
    expect(written.notes[0]).toMatch(/^Spector wrote this text from the documents named below\./);
    expect(JSON.stringify(written)).not.toContain("general knowledge");
  });

  it("is null for anything but a stored answer, and reads as text with every link", () => {
    expect(storedAnswer({ kind: "clarify", question: "Which?" })).toBeNull();
    expect(buildDefenseReport(input({ kind: "answer", answer: { nope: 1 } }))).toBeNull();
    const text = defenseReportText(buildDefenseReport(input(content()))!);
    expect(text).toContain('Source: ER notes.pdf, p. 4: "patient seen in the emergency department" https://spector.example/matters/m1/records/f1?p=4&s=10-52&r=1#passage');
    expect(text).toContain("Status: Needs review.");
    expect(text).not.toMatch(/claude|anthropic|opus|sonnet|haiku|fable/i);
  });
});

describe("its days", () => {
  it("are the firm's: an evening's question and a fact verified that evening aren't the next day's", () => {
    const evening = "2026-12-14T02:30:00.000Z";
    const asked = input(content());
    const [fact] = asked.facts!;
    const report = (timeZone: string) =>
      buildDefenseReport({ ...asked, timeZone, askedAt: evening, facts: [{ ...fact!, versions: fact!.versions.map((v) => ({ ...v, at: evening })) }] })!;
    const approvals = (r: ReturnType<typeof report>) => r.statements.flatMap((s) => (s.approval ? [s.approval] : []));
    expect(report("America/New_York").askedOn).toBe("2026-12-13");
    expect(defenseReportText(report("America/New_York"))).toContain("Asked: 2026-12-13");
    expect(approvals(report("America/New_York"))).toContain("Marked verified by Dana on 2026-12-13");
    expect(approvals(report("UTC"))).toContain("Marked verified by Dana on 2026-12-14");
  });
});

describe("a fact changed after the answer was saved", () => {
  // Saved on March 12 citing the first visit on March 12; the fact is corrected to March 5 the next week.
  const saved = content({
    answer: {
      bottomLine: "The client was first seen on March 12.",
      why: [{ point: "The first visit was on March 12.", source: { kind: "fact", factId: "fact-1" } }],
      missing: [],
      nextStep: "",
      notInRecord: false,
    },
    sources: [],
  });
  const corrected: DefenseFact = {
    id: "fact-1",
    label: "First visit",
    value: "March 5",
    approvedByName: "Dana",
    createdAt: "2026-03-01T09:00:00.000Z",
    updatedAt: "2026-03-19T09:00:00.000Z",
    versionId: "v2",
    classification: "verified",
    retired: false,
    versions: [
      { id: "v1", label: "First visit", value: "March 12", classification: "client_reported", cause: "created", byName: "Sam", at: "2026-03-01T09:00:00.000Z" },
      { id: "v2", label: "First visit", value: "March 5", classification: "verified", cause: "classified", byName: "Dana", at: "2026-03-19T09:00:00.000Z" },
    ],
  };
  const asked = { ...input(saved), askedAt: "2026-03-12T15:00:00.000Z" };

  it("shows Needs review in the row and the bottom line, with the historical sentence and never the new value or its approval", () => {
    const r = buildDefenseReport({ ...asked, facts: [corrected] })!;
    const row = r.statements.find((s) => s.section === "Why")!;
    expect(row).toMatchObject({ text: "The first visit was on March 12.", status: "Needs review", approval: null });
    expect(row.source?.quote ?? null).toBeNull();
    expect(row.reason).toMatch(/changed since this answer/);
    expect(r.statements[0]).toMatchObject({ section: "Bottom line", status: "Needs review" });
    const text = defenseReportText(r);
    expect(text).not.toContain("March 5");
    expect(text).not.toContain("Marked verified by");
    expect(text).not.toContain("Status: Verified");
  });

  it("keeps Verified for a fact unchanged since before the question", () => {
    const r = buildDefenseReport({ ...asked, facts: [{ ...corrected, value: "March 12", updatedAt: null }] })!;
    expect(r.statements.find((s) => s.section === "Why")).toMatchObject({ status: "Verified", source: { quote: "March 12" }, approval: "Marked verified by Dana on 2026-03-19" });
  });

  it("shows Needs review for a reference no time proves, and tells a deleted fact from a fact sheet that couldn't be read", () => {
    const unproven = buildDefenseReport({ ...asked, askedAt: null, facts: [{ ...corrected, updatedAt: null }] })!;
    expect(unproven.statements.find((s) => s.section === "Why")).toMatchObject({ status: "Needs review", approval: null, source: { quote: null } });
    const deleted = buildDefenseReport({ ...asked, facts: [] })!.statements.find((s) => s.section === "Why")!;
    expect(deleted).toMatchObject({ status: "Unverified", source: null, approval: null });
    expect(deleted.reason).toMatch(/no longer on the matter's fact sheet/);
    const unread = buildDefenseReport({ ...asked, facts: null })!;
    const row = unread.statements.find((s) => s.section === "Why")!;
    expect(row).toMatchObject({ status: "Unverified", source: null, approval: null });
    expect(row.reason).toMatch(/couldn't read the matter's fact sheet/);
    expect(unread.notes.join(" ")).toMatch(/couldn't read the matter's fact sheet/);
  });
});

describe("an answer that names the fact version it read (D, Slice 4)", () => {
  const cite = (versionId: string) =>
    content({
      answer: { bottomLine: "The client was first seen on March 12.", why: [{ point: "The first visit was on March 12.", source: { kind: "fact", factId: "fact-1", versionId } }], missing: [], nextStep: "", notInRecord: false },
      sources: [],
    });
  const v = (id: string, value: string, classification: DefenseFact["classification"], cause: string, byName: string | null, at: string) => ({ id, label: "First visit", value, classification, cause, byName, at });
  const fact = (over: Partial<DefenseFact> = {}): DefenseFact => ({
    id: "fact-1",
    label: "First visit",
    value: "March 5",
    approvedByName: "Sam",
    createdAt: "2026-03-01T09:00:00.000Z",
    updatedAt: "2026-03-19T09:00:00.000Z",
    versionId: "v2",
    classification: "unresolved",
    retired: false,
    versions: [v("v1", "March 12", "client_reported", "created", "Sam", "2026-03-01T09:00:00.000Z"), v("v2", "March 5", "unresolved", "corrected", "Dana", "2026-03-19T09:00:00.000Z")],
    ...over,
  });
  const why = (c: unknown, f: DefenseFact) => buildDefenseReport({ ...input(c), facts: [f] })!.statements.find((s) => s.section === "Why")!;

  it("an old report still shows the value the answer read and who recorded it, never the new one", () => {
    const row = why(cite("v1"), fact());
    expect(row).toMatchObject({ status: "Needs review", approval: "Recorded by Sam on 2026-03-01", source: { quote: "March 12" } });
    expect(row.source?.label).toBe("Fact sheet: First visit (Client-reported), as this answer read it");
    expect(row.reason).toMatch(/changed after this answer/);
    expect(JSON.stringify(row)).not.toContain("March 5");
  });

  it("the label of the version read decides: only a verified fact is Verified", () => {
    expect(why(cite("v2"), fact())).toMatchObject({ status: "Needs review", approval: "Added by Sam on 2026-03-01" });
    expect(why(cite("v2"), fact({ classification: "client_reported" }))).toMatchObject({ status: "Unverified" });
    expect(why(cite("v2"), fact({ classification: "attorney_interpretation" }))).toMatchObject({ status: "Unverified" });
    const verified = fact({ versionId: "v3", classification: "verified", versions: [...fact().versions, v("v3", "March 5", "verified", "classified", "Dana", "2026-03-20T09:00:00.000Z")] });
    expect(why(cite("v3"), verified)).toMatchObject({ status: "Verified", approval: "Marked verified by Dana on 2026-03-20", source: { label: "Fact sheet: First visit (Verified fact)", quote: "March 5" } });
    // The same answer, written before the lawyer verified it, doesn't inherit the later decision.
    expect(why(cite("v2"), verified)).toMatchObject({ status: "Needs review", source: { quote: "March 5" } });
  });

  it("a retired fact is Needs review with the value read; a version the fact never had proves nothing; a baseline names nobody", () => {
    const retired = why(cite("v2"), fact({ retired: true, versionId: "v3", versions: [...fact().versions, v("v3", "March 5", "unresolved", "retired", "Dana", "2026-03-21T09:00:00.000Z")] }));
    expect(retired).toMatchObject({ status: "Needs review", source: { quote: "March 5" } });
    expect(retired.reason).toMatch(/retired/);
    expect(why(cite("v9"), fact())).toMatchObject({ status: "Needs review", approval: null, source: { quote: null } });
    const baseline = why(cite("v1"), fact({ versions: [v("v1", "March 12", "unresolved", "baseline", null, "2026-03-01T09:00:00.000Z"), fact().versions[1]!] }));
    expect(baseline.approval).toBe("Recorded before fact history was kept");
  });
});

describe("an answer from a search of the matter's records (D, Slice 5)", () => {
  const absent = (recordScope: unknown) =>
    content({
      answer: {
        bottomLine: "There is no record of back pain before the collision.",
        why: [{ point: "The ER note records the visit.", source: { kind: "record", recordRef: "r1", quote: "patient seen in the emergency department", span: SPAN } }],
        missing: [],
        nextStep: "",
        notInRecord: false,
      },
      sources: [],
      recordScope,
    });
  const searched = { quoted: 6, pages: 8, review: null };

  it("says what was searched, and holds back a claim that something isn't in the records", () => {
    const r = buildDefenseReport(input(absent(searched)))!;
    expect(r.notes).toContain("Focused search: quoted 6 pages of 8 readable on this matter. Not a full review of the records.");
    expect(r.statements[0]).toMatchObject({ section: "Bottom line", text: "(held back)", status: "Unverified" });
    expect(r.statements[0]!.reason).toMatch(/only 6 pages of 8 were searched/);
    expect(defenseReportText(r)).not.toContain("no record of back pain");
    // A statement that claims no absence is left as it was.
    expect(r.statements[1]!.text).toBe("The ER note records the visit.");
  });

  it("under a review that covered every page the claim is kept, and is never Verified", () => {
    const r = buildDefenseReport(input(absent({ ...searched, review: { id: "rv1", covers: true, finishedAt: "2026-12-13T09:00:00.000Z" } })))!;
    expect(r.statements[0]!.text).toBe("There is no record of back pain before the collision.");
    expect(r.statements[0]!.status).not.toBe("Verified");
    expect(r.statements[0]!.reason).toMatch(/nothing checks a claim of absence yet/);
    // A review that no longer covers the records is the same as none.
    const stale = buildDefenseReport(input(absent({ ...searched, review: { id: "rv1", covers: false, finishedAt: null } })))!;
    expect(stale.statements[0]!.text).toBe("(held back)");
  });

  it("holds back the claim in the next step too", () => {
    const c = absent(searched) as { answer: { nextStep: string } };
    c.answer.nextStep = "Tell the adjuster the records do not show prior treatment. Then request the imaging.";
    const r = buildDefenseReport(input(c))!;
    expect(r.nextStep).not.toContain("do not show prior treatment");
    expect(r.nextStep).toContain("Then request the imaging.");
  });

  it("an answer stored without a scope reads as before", () => {
    const r = buildDefenseReport(input(absent(undefined)))!;
    expect(r.statements[0]!.text).toBe("There is no record of back pain before the collision.");
    expect(r.notes.join(" ")).not.toMatch(/Focused search/);
  });
});

describe("the AI used for one answer", () => {
  const at = (s: number) => new Date(Date.parse("2026-12-13T10:00:00.000Z") + s * 1000).toISOString();
  const asked = "2026-12-13T10:00:00.000500Z";
  const next = "2026-12-13T10:05:00.000Z";
  it("keeps this turn's calls, not the last turn's trailing ones or the next turn's opening one", () => {
    const rows = [
      { at: at(-5), purpose: "suggest_next" },
      { at: at(-1), purpose: "route" },
      { at: at(0), purpose: "chat_general" },
      { at: at(2), purpose: "compose" },
      { at: at(20), purpose: "suggest_next" },
      { at: at(299), purpose: "route" },
      { at: at(300), purpose: "compose" },
    ];
    expect(answerWork(rows, asked, next).map((r) => `${r.purpose}@${Date.parse(r.at) / 1000 - Date.parse("2026-12-13T10:00:00.000Z") / 1000}`)).toEqual([
      "route@-1",
      "chat_general@0",
      "compose@2",
      "suggest_next@20",
    ]);
    expect(answerWork(rows, asked, null)).toHaveLength(6);
  });
});

describe("AI calls that couldn't be read", () => {
  it("are said as unread, never as none", () => {
    const r = buildDefenseReport({ ...input(content()), work: null })!;
    expect(r.aiUsed).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/couldn't read this answer's AI calls/);
    expect(r.notes.join(" ")).not.toMatch(/No AI calls/);
  });
});

describe("citations that leave Spector (D, Slice 7)", () => {
  const withQuote = (quote: string, span: Record<string, unknown> = SPAN) => {
    const c = content();
    const source = c.answer.why[0]!.source as { span: unknown; quote: string };
    source.span = span;
    source.quote = quote;
    return buildDefenseReport(input(c))!;
  };

  it("the report's text and its spreadsheet file give the same citation, with an app link and no other address", () => {
    const r = withQuote('He wrote: "rent, late"\nSecond line.', { ...SPAN, revision: 2 });
    const [c] = reportCitations(r);
    expect(c).toMatchObject({ record: "ER notes.pdf", page: 4, revision: 2 });
    expect(c!.link).toMatch(/^https?:\/\/[^/]+\/matters\/m1\/records\/f1\?p=4&s=10-52&r=2#passage$/);
    expect(defenseReportText(r)).toContain(`Source: ER notes.pdf, p. 4 (text version 2): "He wrote: "rent, late" Second line." ${c!.link}`);
    const csv = reportCitationsCsv(r)!;
    expect(csv).toContain('"He wrote: ""rent, late""\nSecond line."');
    expect(csv.split("\r\n")[0]).toBe('"Record","File page","Printed page","Quote","Text version","Link"');
  });

  it("a formula-like quote is guarded in the file, and a report that cites no record has no file", () => {
    expect(reportCitationsCsv(withQuote("=cmd|' /C calc'!A0 was typed in the note"))).toContain(`"'=cmd|' /C calc'!A0 was typed in the note"`);
    // Without the app's own address a link would open nothing outside the app: no file is offered.
    expect(reportCitationsCsv(buildDefenseReport({ ...input(content()), origin: "" })!)).toBeNull();
    const none = content();
    none.answer.why = [];
    none.answer.missing = [];
    expect(reportCitationsCsv(buildDefenseReport(input(none))!)).toBeNull();
  });
});

describe("a record quote on a doubtful scan (D, Slice 3)", () => {
  const PASS = { kind: "proposition_support", outcome: "pass", performedBy: "auditor_model", reason: "The passage says this." };
  const POINT = "The ER note records the visit.";
  const row = (span: Record<string, unknown>, pages?: PagesNow, support: unknown = PASS) => {
    const c = content({ sources: support === undefined ? [] : [{ type: "source", item: "why", index: 0, citation: null, quote: null, support }] });
    (c.answer.why[0]!.source as { span: unknown }).span = span;
    const report = buildDefenseReport({ ...input(c), ...(pages === undefined ? {} : { pages }) })!;
    return { row: report.statements.find((s) => s.text === POINT)!, bottom: report.statements[0]!, text: defenseReportText(report) };
  };
  const { quality: _q, revision: _r, ...OLD } = SPAN;
  const page = (over: Record<string, unknown> = {}) => ({ "f1:4": { quality: "low_confidence", revision: 1, comparisons: [], ...over } }) as PagesNow;

  it("a reviewer's 'supports' on low-confidence text is Needs review in the row, the summary and the export", () => {
    const r = row({ ...SPAN, quality: "low_confidence" });
    expect(r.row).toMatchObject({ status: "Needs review", reason: expect.stringContaining("hard to read") });
    expect(r.bottom.status).toBe("Needs review");
    expect(r.text).toContain("hard to read");
    expect(r.text).not.toMatch(/The ER note records the visit\.[^\n]*\n[^\n]*Verified/);
  });

  it("a page that a person typed in is Needs review for that reason, until somebody compares it", () => {
    const span = { ...SPAN, quality: "low_confidence", typed: true };
    const typed = (over: Record<string, unknown> = {}) => page({ quality: "typed", ...over });
    for (const pages of [undefined, typed()]) {
      const r = row(span, pages);
      expect(r.row).toMatchObject({ status: "Needs review", reason: expect.stringContaining("a person typed in its text") });
      expect(r.row.reason).not.toContain("hard to read");
      expect(r.text).toContain("a person typed in its text");
      expect(r.text).toContain("typed by a person");
    }
    expect(row(span, typed({ comparisons: [{ start: 0, end: 5000, outcome: "matches" }] })).row.status).toBe("Verified");
    expect(row(span, typed({ revision: 2 })).row).toMatchObject({ status: "Needs review", reason: expect.not.stringContaining("typed in its text") });
  });

  it("names the number printed on the page in the row, the text and the file, also for an answer from before it was known", () => {
    for (const [span, pages] of [[{ ...SPAN, printedPage: "12" }, undefined], [SPAN, page({ quality: "ok", printedPage: "12" })]] as const) {
      const r = row(span, pages);
      expect(r.row.source!.label).toBe("ER notes.pdf, p. 4 (printed p. 12)");
      expect(r.text).toContain("Source: ER notes.pdf, p. 4 (printed p. 12): ");
      expect(r.row.source!.citation).toMatchObject({ page: 4, printedPage: "12" });
    }
    expect(row(SPAN, page({ quality: "ok" })).row.source!.label).toBe("ER notes.pdf, p. 4");
  });

  it("the clean control is Verified", () => {
    expect(row(SPAN).row.status).toBe("Verified");
    expect(row(SPAN, page({ quality: "ok" })).row.status).toBe("Verified");
  });

  it("a canceled review stays Needs review, and says both what wasn't checked and that the page is doubtful", () => {
    const r = row({ ...SPAN, quality: "low_confidence" }, undefined, null).row;
    expect(r.status).toBe("Needs review");
    expect(r.reason).toContain("hasn't been checked");
    expect(r.reason).toContain("hard to read");
  });

  it("an older quote with no recorded reading is Needs review until its page proves it", () => {
    expect(row(OLD).row).toMatchObject({ status: "Needs review", reason: expect.stringContaining("Nothing shows how well this page was read") });
    expect(row(OLD, page({ quality: "ok" })).row.status).toBe("Verified");
    expect(row(OLD, page({ quality: "ok", revision: 2 })).row.status).toBe("Needs review");
  });

  it("a member's comparison with the image lifts the doubt, and the report says so", () => {
    const r = row({ ...SPAN, quality: "low_confidence" }, page({ comparisons: [{ start: 0, end: 60, outcome: "matches" }] })).row;
    expect(r).toMatchObject({ status: "Verified", reason: expect.stringContaining("A member compared the passage with the original page.") });
    expect(row(SPAN, page({ quality: "ok", comparisons: [{ start: 10, end: 52, outcome: "differs" }] })).row).toMatchObject({
      status: "Needs review",
      reason: expect.stringContaining("found the text differs"),
    });
  });

  it("a quote whose words stand twice on the page is Needs review until a member says which place is meant (Slice 6)", () => {
    const twice = (picked: { start: number; end: number } | null) => page({ quality: "ok", repeats: [{ start: 10, end: 52, of: 2, picked }] });
    expect(row(SPAN, twice(null)).row).toMatchObject({ status: "Needs review", reason: expect.stringContaining("appear more than once on this page") });
    expect(row(SPAN, twice({ start: 90, end: 132 })).row.status).toBe("Verified");
    // Another quote's repeat on the same page says nothing of this one.
    expect(row(SPAN, page({ quality: "ok", repeats: [{ start: 60, end: 70, of: 2, picked: null }] })).row.status).toBe("Verified");
  });

  it("a page corrected after the answer never keeps Verified, and a removed or unread page is Unverified", () => {
    expect(row(SPAN, page({ quality: "ok", revision: 2 })).row).toMatchObject({ status: "Needs review", reason: expect.stringContaining("corrected after this answer") });
    expect(row(SPAN, { "f1:4": null }).row).toMatchObject({ status: "Unverified", reason: "The record is no longer on the matter." });
    // A page the lookup never asked for is not a page that is gone.
    expect(row(SPAN, {}).row.status).toBe("Verified");
    expect(row(SPAN, "unread").row.status).toBe("Unverified");
  });

  it("lists the pages an answer quotes from", () => {
    expect(answerRecordPages(content())).toEqual([{ fileId: "f1", pageNo: 4, start: 10, end: 52 }]);
    expect(answerRecordPages({ kind: "note" })).toEqual([]);
  });
});
