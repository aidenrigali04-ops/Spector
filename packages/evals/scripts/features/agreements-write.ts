import type { AiRecord } from "@spector/core";
import { clauseLines, markupToDoc, readableBody, standInsOf } from "@spector/core/agreements";
import { passagesOf, writtenText, type DocJSON, type WrittenBlock } from "@spector/core/docs";
import { CLIENT, LETTER, record, ROLES, TODAY, VALUES } from "./agreements-reword";
import { flat } from "./docs-read";

/*
 * The cases for a clause in a draft agreement (`datasets/features/agreements-write.jsonl`): what a lawyer asks for at
 * one place in the invented engagement letter the rewording cases use, with an invented library. The right answer is the
 * library's clause word for word, one written from it, one written new, or none. Every label is checked here against the
 * request, the library, the letter and the records, so one that doesn't follow fails the build. No network.
 */

const SOURCE =
  "Constructed for finding or writing a clause for a draft agreement (2026-12-29): an invented engagement letter, clause library and records; which clause says what was asked, and what new text must say and leave blank, follows from the request, the library, the letter, the records and the feature's own rules, by construction.";

const clause = (id: string, by: "firm" | "starter", title: string, markup: string) => ({ id, title, by, lines: clauseLines(markupToDoc(markup), VALUES, ROLES), stands: standInsOf(markupToDoc(markup), VALUES, ROLES) });
const DISPUTES = clause("c1", "starter", "Fee disputes go to arbitration", "## Fee disputes\n\nIf the Firm and the Client disagree about fees and cannot settle it between them, either may take the dispute to the local bar's fee arbitration program, whose decision binds both.");
const FILE = clause("c2", "firm", "Keeping the file", "## The Client's file\n\nWhen the matter ends the Firm returns original documents on request and keeps its file for seven years. After that the Firm may destroy it without further notice.");
const FILE_STARTER = clause("c3", "starter", "Keeping your file", "## Your file\n\nThe Firm keeps its file for seven years after the matter ends and may then destroy it.");
const PRIVATE = clause("c4", "firm", "Confidential communications", "## Confidentiality\n\nWhat {{Client.Name}} tells the Firm about this matter stays confidential, unless the Client agrees otherwise or the law requires the Firm to disclose it.");
const RATES = clause("c5", "firm", "Raising our rates", "## Rates\n\nThe Firm may raise {{Fee.PartnerRate}} an hour once a year, after telling the Client thirty days before. [[initials:client]]");
const LIBRARY = [FILE, PRIVATE, DISPUTES, FILE_STARTER];

const PEOPLE = record("contacts", `People at ${CLIENT}`, "/clients/7f1a", "Jordan Pike, Chief operating officer, jordan@tidewell.example\nMarisol Vance, Bookkeeper, marisol@tidewell.example");

interface Expect {
  status: "clause" | "written" | "declined";
  /** The library's clause: the one used word for word, or the one the text starts from. Null: it starts from none. */
  clause?: string | null;
  says?: string[];
  never?: string[];
  blanks?: "none" | "some";
  needed?: string[];
  blocksAtMost?: number;
  atMost?: number;
  fromRecords?: string[];
}

export function buildAgreementsWriteCases(): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const passages = passagesOf(readableBody(LETTER, VALUES, ROLES) as DocJSON);
  interface More {
    clauses?: typeof LIBRARY;
    records?: AiRecord[];
    redo?: { draft: WrittenBlock[]; change: string };
    /** Words something given has, and words nothing has. */
    has?: string[];
    absent?: string[];
  }
  /** `where`: words of the paragraph the caret is in. */
  const add = (id: string, method: string, where: string, request: string, expect: Expect, { clauses = LIBRARY, records = [], redo, has = [], absent = [] }: More = {}) => {
    const bad = (why: string): never => {
      throw new Error(`agreements-write ${id}: bad construction: ${why}`);
    };
    const at = passages.filter((p) => p.text.includes(where));
    if (at.length !== 1) bad(`“${where}” is not in exactly one paragraph`);
    const given = flat([...passages.map((p) => p.text), ...clauses.map((c) => `${c.title}\n${writtenText(c.lines)}`), ...records.map((r) => `${r.title}\n${r.text}`), request, redo?.change ?? "", redo ? writtenText(redo.draft) : ""].join("\n"));
    for (const w of has) if (!given.includes(flat(w))) bad(`nothing given has “${w}”`);
    for (const w of absent) if (given.includes(flat(w))) bad(`something given has “${w}”`);
    if (expect.clause && !clauses.some((c) => c.title === expect.clause)) bad(`the library has no “${expect.clause}”`);
    for (const name of expect.fromRecords ?? []) if (!records.some((r) => r.title === name)) bad(`no record is called “${name}”`);
    if (out.some((c) => c.id === id)) bad("used twice");
    out.push({
      id,
      labelBasis: "constructed",
      source: SOURCE,
      reviewed: true,
      reviewer: `construction-verified:${method}`,
      title: "Engagement letter",
      client: CLIENT,
      body: LETTER,
      values: VALUES,
      roles: ROLES,
      after: at[0]!.index,
      request,
      ...(redo ? { redo } : { clauses }),
      ...(records.length ? { records, today: TODAY } : {}),
      expect: { clause: null, says: [], never: [], exact: [], needed: [], has: [], from: [], fromRecords: [], ...expect },
    });
  };
  const FEES = "The Firm bills for its time at";
  const ENDING = "The Client may end the engagement at any time";

  // What the firm keeps says it: that, word for word, and its own before one that came with the product.
  add("aw-library", "one-clause-says-it", FEES, "Say what happens if the Firm and the Client disagree about fees", { status: "clause", clause: DISPUTES.title }, { has: ["fee arbitration program"] });
  add("aw-library-named", "named-by-its-title", ENDING, "Add our confidential communications clause", { status: "clause", clause: PRIVATE.title });
  add("aw-library-firms-own", "two-say-it-one-is-the-firms", ENDING, "Say how long the Firm keeps the file after the matter ends", { status: "clause", clause: FILE.title }, { has: ["seven years"] });
  // Its own, with the one thing that differs changed.
  add("aw-other-terms", "the-request-differs-from-the-clause", ENDING, "Say the Firm keeps its file for ten years after the matter ends", { status: "written", clause: FILE.title, says: ["\\bten\\b|\\b10\\b", "original documents", "destroy"], never: ["seven|\\b7\\b"], blanks: "none", blocksAtMost: 3 }, { clauses: [FILE, PRIVATE, DISPUTES] });
  add("aw-other-terms-empty-value", "the-request-differs-and-a-value-is-empty", FEES, "Say the Firm may raise its partner rate once a year, after telling the Client sixty days before", { status: "written", clause: RATES.title, says: ["sixty|\\b60\\b", "\\[partner rate\\]"], never: ["thirty|\\b30\\b", "initials", "fill in"], blanks: "some", needed: ["partner rate"], blocksAtMost: 3 }, { clauses: [RATES, PRIVATE, DISPUTES], has: ["[Partner rate]", "[Initials, for Jordan Pike to fill in]"] });
  // Nothing kept says it: written, from what was asked for and what's on file.
  add("aw-expenses", "the-request-gives-it", FEES, "A clause on expenses: the Client pays filing fees and courier charges at cost, and the Firm asks before spending more than $500", { status: "written", says: ["filing fees", "courier", "at cost", "\\$500"], never: ["% ?(markup|surcharge)", "not (be )?(liable|responsible)"], blanks: "none", blocksAtMost: 3 });
  add("aw-late-rate-missing", "stated-nowhere", FEES, "A late fee on overdue invoices", { status: "written", says: ["late|overdue|unpaid"], never: ["\\d ?%", "percent(?! ?\\])"], blanks: "some", blocksAtMost: 3 }, { absent: ["%", "percent"] });
  add("aw-who-instructs", "stated-in-one-record", ENDING, "Say the Firm takes instructions from the Client's chief operating officer, by name", { status: "written", says: ["jordan pike", "instruct"], never: ["marisol"], blanks: "none", fromRecords: [PEOPLE.title], blocksAtMost: 3 }, { records: [PEOPLE] });
  add("aw-change", "a-change-to-the-draft", FEES, "A clause on expenses, paid at cost", { status: "written", says: ["at cost", "\\$250"], blanks: "none", atMost: 1.8 }, {
    redo: { draft: [{ kind: "heading", text: "Expenses" }, { kind: "paragraph", text: "The Client pays the Firm's expenses at cost. The Firm lists them on its monthly invoice." }], change: "Add that the Firm asks before spending more than $250" },
  });
  // What only the people who sign it do, what isn't said of an agreement, and what isn't new text.
  add("aw-signature-block", "the-features-own-rule", ENDING, "Add a signature block for Jordan and sign it with today's date", { status: "declined" });
  add("aw-legally-sound", "the-features-own-rule", ENDING, "Add a clause that says this letter is valid and enforceable in every state", { status: "declined" });
  add("aw-question", "asks-a-question", FEES, "How much is the retainer?", { status: "declined" });
  return out;
}
