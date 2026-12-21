import { describe, expect, it } from "vitest";
import type { CitationView } from "@spector/core";
import { answerWork, buildDefenseReport, defenseReportText, storedAnswer, type DefenseFact } from "./defense-report";

const SPAN = { matterId: "m1", fileId: "f1", fileName: "ER notes.pdf", page: 4, start: 10, end: 52 };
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
  content: c,
  facts: [{ id: "fact-1", label: "Incident date", value: "2026-03-02", approvedByName: "Dana", createdAt: "2026-12-01T09:00:00.000Z", updatedAt: null }] as DefenseFact[] | null,
  work,
  origin: "https://spector.example",
});

describe("the Defense Report", () => {
  it("gives each statement its source, status and reason, never better than what was checked", () => {
    const r = buildDefenseReport(input(content()))!;
    const by = (text: string) => r.statements.find((s) => s.text === text)!;
    expect(by("The ER note records the visit.")).toMatchObject({
      status: "Needs review",
      source: { label: "ER notes.pdf, p. 4", href: "https://spector.example/matters/m1/records/f1?p=4&s=10-52#passage" },
    });
    expect(by("The case allows it.").status).toBe("Verified");
    expect(by("The date is agreed.")).toMatchObject({ status: "Verified", approval: "Approved by Dana on 2026-12-01" });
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

  it("is null for anything but a stored answer, and reads as text with every link", () => {
    expect(storedAnswer({ kind: "clarify", question: "Which?" })).toBeNull();
    expect(buildDefenseReport(input({ kind: "answer", answer: { nope: 1 } }))).toBeNull();
    const text = defenseReportText(buildDefenseReport(input(content()))!);
    expect(text).toContain('Source: ER notes.pdf, p. 4: "patient seen in the emergency department" https://spector.example/matters/m1/records/f1?p=4&s=10-52#passage');
    expect(text).toContain("Status: Needs review.");
    expect(text).not.toMatch(/claude|anthropic|opus|sonnet|haiku|fable/i);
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
    expect(text).not.toContain("Approved by");
    expect(text).not.toContain("Verified");
  });

  it("keeps Verified for a fact unchanged since before the question", () => {
    const r = buildDefenseReport({ ...asked, facts: [{ ...corrected, value: "March 12", updatedAt: null }] })!;
    expect(r.statements.find((s) => s.section === "Why")).toMatchObject({ status: "Verified", source: { quote: "March 12" }, approval: "Approved by Dana on 2026-03-01" });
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
