import { citationText, guardCell, type XlsxCell } from "@spector/core";
import type { EarlierAnswer, ReviewCell, ReviewDocument, ReviewQuestion, ReviewTable } from "@/server/review-tables/queries";
import { formatAnswer, formatMoment, REVIEW_STATUS_LABELS, reviewStatus, sourceHref } from "./review-tables";

/*
 * A review table as a spreadsheet (phase 5, slice 3). One row per document, and four columns per question: the
 * answer, who gave it, its review state, and where it came from. The file is made from the table as the person exporting it
 * reads it, so a table behind a wall exports nothing. An excluded document stays in, saying so and why: a row
 * that silently went missing would read as a document nobody looked at.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A number a spreadsheet holds exactly: up to 15 digits in all. */
const EXACT = /^-?(?=[\d.]{1,16}$)\d+(\.\d+)?$/;

const header = (q: ReviewQuestion) => (q.version > 1 ? `${q.question} (version ${q.version})` : q.question);

function documentStatus(d: ReviewDocument, timeZone: string): string {
  const parts: string[] = [];
  if (d.excluded) parts.push(`Excluded from review: ${d.excluded.reason} (${d.excluded.byName}, ${formatMoment(d.excluded.at, timeZone)})`);
  if (d.removed) parts.push("Removed from the matter");
  return parts.join(". ");
}

function answerCell(q: ReviewQuestion, answer: string): XlsxCell {
  if (q.answerType === "yes_no") return answer === "yes" ? "Yes" : answer === "no" ? "No" : answer;
  if (q.answerType === "date" && DAY.test(answer)) return { date: answer };
  if (q.answerType === "number" && EXACT.test(answer) && answer.replace(/[-.]/g, "").length <= 15) return Number(answer);
  return answer;
}

/** Who answered a cell and when, and what Spector had suggested when the answer began as its suggestion. */
export function answeredText(q: ReviewQuestion, cell: ReviewCell, timeZone: string): string {
  const by = `${cell.answeredByName}, ${formatMoment(cell.answeredAt, timeZone)}`;
  if (!cell.began) return by;
  return `${by}. Started as Spector's suggestion${cell.began.answer === cell.answer ? "" : `: ${formatAnswer(q.answerType, cell.began.answer)}`}`;
}

/** The answer a document had under the question's earlier wording, where it has none now. It stays out of the answer's own column, so nothing counts it as an answer to the question as asked. */
const earlierText = (e: EarlierAnswer) => `Not answered. Version ${e.version} answer: ${formatAnswer(e.answerType, e.answer)} (${e.answeredByName})`;

/** A cell's review state in a sentence, with who decided and when. */
export function reviewText(cell: ReviewCell, timeZone: string): string {
  const status = reviewStatus(cell);
  const r = cell.review;
  if (!status || !r) return "Not reviewed";
  const who = `${r.byName}, ${formatMoment(r.at, timeZone)}`;
  if (status === "changed") {
    return `${REVIEW_STATUS_LABELS.changed}: the answer or its source changed after it was marked ${r.decision === "reviewed" ? "reviewed" : "needs review"} (${who})`;
  }
  if (status === "again") return `${REVIEW_STATUS_LABELS.again}: the source no longer reads as it did when reviewed (${who})`;
  if (status === "reviewed") return `Reviewed by ${who}`;
  return `Needs review${r.reason ? `: ${r.reason}` : ""} (${who})`;
}

/** Where a cell's answer came from, as a citation with a link into the app; empty with no source. */
export function sourceText(table: Pick<ReviewTable, "matterId">, d: ReviewDocument, cell: ReviewCell, origin: string): string {
  const s = cell.source;
  if (!s) return "";
  const citation = citationText({
    record: d.name,
    page: s.pageNo,
    ...(s.printedPage ? { printedPage: s.printedPage } : {}),
    quote: s.quote,
    revision: s.stale ? null : s.revision,
    typed: s.typed,
    link: `${origin.replace(/\/+$/, "")}${sourceHref(table.matterId, d.fileId, s)}`,
  });
  return s.stale ? `Source changed since it was linked. As linked: ${citation}` : citation;
}

/** The table's rows for a spreadsheet, the first being the header. */
export function reviewExportRows(table: ReviewTable, origin: string, timeZone: string): XlsxCell[][] {
  const cells = new Map(table.cells.map((c) => [`${c.rowId}:${c.columnId}`, c]));
  const earlier = new Map(table.earlier.map((e) => [`${e.rowId}:${e.columnId}`, e]));
  const head: XlsxCell[] = ["Document", "Document status", ...table.questions.flatMap((q) => [header(q), `${header(q)}: answered by`, `${header(q)}: review`, `${header(q)}: source`])];
  const body = table.documents.map((d): XlsxCell[] => [
    d.name,
    documentStatus(d, timeZone),
    ...table.questions.flatMap((q): XlsxCell[] => {
      const cell = cells.get(`${d.id}:${q.id}`);
      const before = earlier.get(`${d.id}:${q.id}`);
      if (!cell) return ["", before ? earlierText(before) : "", "", ""];
      return [answerCell(q, cell.answer), answeredText(q, cell, timeZone), reviewText(cell, timeZone), sourceText(table, d, cell, origin)];
    }),
  ]);
  return [head, ...body];
}

const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`;

/**
 * The rows as CSV text (RFC 4180), every row ending with CRLF. Text is quoted, and text a spreadsheet could read
 * as a formula gets a leading apostrophe, so it is shown, never run. A number the database checked is written
 * bare, so a negative one stays a number.
 */
export function reviewCsv(rows: readonly (readonly XlsxCell[])[]): string {
  const cell = (c: XlsxCell): string => {
    if (c === null) return "";
    if (typeof c === "number") return String(c);
    if (typeof c === "string") return quoted(guardCell(c));
    return c.time ? `${c.date} ${c.time}` : c.date;
  };
  return rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("");
}

/** "Diligence – review table – 2026-12-22.csv", on the firm's calendar; the name keeps only what a file name can hold. */
export function reviewExportFileName(name: string, format: "csv" | "xlsx", now: Date, timeZone: string): string {
  const day = now.toLocaleDateString("en-CA", { timeZone });
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Review table";
  return `${safe} – review table – ${day}.${format}`;
}
