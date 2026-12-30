import { describe, expect, it } from "vitest";
import type { ReviewCell, ReviewTable } from "@/server/review-tables/queries";
import { reviewCsv, reviewExportFileName, reviewExportRows, reviewText } from "./review-export";
import { reviewStatus } from "./review-tables";

/* A review table as a spreadsheet (phase 5, slice 3): what each cell says, and that nothing in it can run. */

const TZ = "America/New_York";
const AT = "2026-12-22T15:04:00.000Z";
const cell = (over: Partial<ReviewCell>): ReviewCell => ({
  rowId: "r1",
  columnId: "q1",
  answer: "Delaware",
  answeredByName: "Dana Okafor",
  answeredAt: AT,
  source: null,
  review: null,
  began: null,
  seen: "x",
  ...over,
});
const source = { pageNo: 3, start: 10, end: 18, quote: "Delaware", linkedByName: "Sam Reyes", linkedAt: AT, revision: 2, stale: false, typed: false, printedPage: null };
const review = { decision: "reviewed" as const, reason: null, byName: "Sam Reyes", at: AT, outdated: false };
const question = (over: Partial<ReviewTable["questions"][number]>) => ({
  id: "q1",
  question: "What law governs?",
  answerType: "text" as const,
  choices: null,
  version: 1,
  writtenByName: "Dana Okafor",
  writtenAt: AT,
  history: [],
  ...over,
});
const table = (over: Partial<ReviewTable>): ReviewTable => ({
  id: "t1",
  name: "Diligence",
  matterId: "m1",
  matterLabel: "Ridgeway",
  matterDeleted: false,
  createdByName: "Dana Okafor",
  createdAt: AT,
  questions: [question({})],
  documents: [{ id: "r1", fileId: "f1", name: "Purchase agreement.pdf", removed: false, excluded: null }],
  cells: [],
  earlier: [],
  ...over,
});

describe("a cell's review state", () => {
  it("puts a change after the decision first, and never reads reviewed beside a changed source", () => {
    expect(reviewStatus(cell({}))).toBeNull();
    expect(reviewStatus(cell({ review }))).toBe("reviewed");
    expect(reviewStatus(cell({ review, source: { ...source, stale: true } }))).toBe("again");
    expect(reviewStatus(cell({ review: { ...review, outdated: true }, source: { ...source, stale: true } }))).toBe("changed");
    expect(reviewStatus(cell({ review: { ...review, decision: "needs_review" } }))).toBe("needs_review");
  });

  it("is written out with who decided and when", () => {
    expect(reviewText(cell({}), TZ)).toBe("Not reviewed");
    expect(reviewText(cell({ review }), TZ)).toBe("Reviewed by Sam Reyes, Dec 22, 2026, 10:04 AM");
    expect(reviewText(cell({ review: { ...review, decision: "needs_review", reason: "Check the schedule" } }), TZ)).toBe(
      "Needs review: Check the schedule (Sam Reyes, Dec 22, 2026, 10:04 AM)",
    );
    expect(reviewText(cell({ review: { ...review, outdated: true } }), TZ)).toMatch(/^Changed since review: .* marked reviewed \(Sam Reyes/);
    expect(reviewText(cell({ review, source: { ...source, stale: true } }), TZ)).toMatch(/^Review again: the source no longer reads/);
  });
});

describe("the export's rows", () => {
  it("say that a source's page was typed by a person", () => {
    const one = (typed: boolean) =>
      reviewExportRows(table({ questions: [question({})], documents: [{ id: "r1", fileId: "f1", name: "Fax.pdf", removed: false, excluded: null }], cells: [cell({ source: { ...source, typed } })] }), "https://spector.test", TZ)[1]!.at(-1);
    expect(one(true)).toMatch(/^Fax\.pdf, p\. 3, typed by a person/);
    expect(one(false)).not.toContain("typed by a person");
  });

  it("give the number printed on the page after the file's page", () => {
    const one = (printedPage: string | null) =>
      reviewExportRows(table({ questions: [question({})], documents: [{ id: "r1", fileId: "f1", name: "Fax.pdf", removed: false, excluded: null }], cells: [cell({ source: { ...source, printedPage } })] }), "https://spector.test", TZ)[1]!.at(-1);
    expect(one("SMITH 000123")).toMatch(/^Fax\.pdf, p\. 3 \(printed SMITH 000123\)/);
    for (const none of [null, "3"]) expect(one(none)).not.toContain("printed");
  });

  it("give each question its answer, review state and source, and blanks where nothing was answered", () => {
    const rows = reviewExportRows(
      table({
        questions: [question({}), question({ id: "q2", question: "Signed on", answerType: "date", version: 3 }), question({ id: "q3", question: "Price", answerType: "number" })],
        documents: [
          { id: "r1", fileId: "f1", name: "Purchase agreement.pdf", removed: false, excluded: null },
          { id: "r2", fileId: "f2", name: "Side letter.pdf", removed: true, excluded: { reason: "Superseded", byName: "Dana Okafor", at: AT } },
        ],
        cells: [
          cell({ source, review }),
          cell({ columnId: "q2", answer: "2026-03-01" }),
          cell({ columnId: "q3", answer: "1200.50" }),
          cell({ rowId: "r2", columnId: "q3", answer: "123456789012345678" }),
        ],
      }),
      "https://spector.test/",
      TZ,
    );
    expect(rows[0]).toEqual([
      "Document",
      "Document status",
      "What law governs?",
      "What law governs?: review",
      "What law governs?: source",
      "Signed on (version 3)",
      "Signed on (version 3): review",
      "Signed on (version 3): source",
      "Price",
      "Price: review",
      "Price: source",
    ]);
    expect(rows[1]).toEqual([
      "Purchase agreement.pdf",
      "",
      "Delaware",
      "Reviewed by Sam Reyes, Dec 22, 2026, 10:04 AM",
      'Purchase agreement.pdf, p. 3 (text version 2): "Delaware" https://spector.test/matters/m1/records/f1?p=3&s=10-18&r=2#passage',
      { date: "2026-03-01" },
      "Not reviewed",
      "",
      1200.5,
      "Not reviewed",
      "",
    ]);
    // A number too long for a spreadsheet to hold exactly stays text, digit for digit.
    expect(rows[2]).toEqual([
      "Side letter.pdf",
      "Excluded from review: Superseded (Dana Okafor, Dec 22, 2026, 10:04 AM). Removed from the matter",
      "",
      "",
      "",
      "",
      "",
      "",
      "123456789012345678",
      "Not reviewed",
      "",
    ]);
  });

  it("say a changed source is changed, and link it without naming a reading", () => {
    const rows = reviewExportRows(table({ cells: [cell({ source: { ...source, stale: true } })] }), "https://spector.test", TZ);
    expect(rows[1]![4]).toBe(
      'Source changed since it was linked. As linked: Purchase agreement.pdf, p. 3: "Delaware" https://spector.test/matters/m1/records/f1?p=3&s=10-18#passage',
    );
  });
});

describe("the CSV", () => {
  it("quotes text, doubles quote marks, keeps line breaks in their cell, and ends rows with CRLF", () => {
    expect(reviewCsv([["a", 'say "hi"', "two\nlines"], [null, 12.5, { date: "2026-03-01" }]])).toBe('"a","say ""hi""","two\nlines"\r\n,12.5,2026-03-01\r\n');
  });

  it("never lets an answer, a reason, a document name or a question run as a formula", () => {
    const csv = reviewCsv(
      reviewExportRows(
        table({
          questions: [question({ question: "=1+1" })],
          documents: [{ id: "r1", fileId: "f1", name: "@SUM(A1).pdf", removed: false, excluded: { reason: "+cmd|' /C calc'!A0", byName: "Dana Okafor", at: AT } }],
          cells: [cell({ answer: " =HYPERLINK(\"https://example.test\")", review: { ...review, decision: "needs_review", reason: "-2+3" } })],
        }),
        "https://spector.test",
        TZ,
      ),
    );
    const cells = csv.split("\r\n").flatMap((line) => line.match(/"(?:[^"]|"")*"/g) ?? []);
    expect(cells.filter((c) => /^"\s*[=+\-@]/.test(c))).toEqual([]);
    expect(csv).toContain('"\'=1+1"');
    expect(csv).toContain('"\'@SUM(A1).pdf"');
    expect(csv).toContain('"\' =HYPERLINK(""https://example.test"")"');
    // A negative number the database checked stays a number.
    expect(reviewCsv([[-5]])).toBe("-5\r\n");
  });
});

describe("the file's name", () => {
  it("carries the table's name and the firm's day, without characters a file name can't hold", () => {
    expect(reviewExportFileName('Diligence: "phase 1" / final', "xlsx", new Date("2026-12-23T03:00:00Z"), TZ)).toBe("Diligence phase 1 final – review table – 2026-12-22.xlsx");
    expect(reviewExportFileName("///", "csv", new Date(AT), TZ)).toBe("Review table – review table – 2026-12-22.csv");
  });
});
