import type { AiRecord } from "@spector/core";
import { feeLinesIn, markupToDoc, readableBody, type PMDoc } from "@spector/core/agreements";
import { passagesOf, rewritePieces, type DocJSON, type RewriteStyle } from "@spector/core/docs";
import { days, flat } from "./docs-read";

/*
 * The cases for rewording part of a draft agreement (`datasets/features/agreements-reword.jsonl`): paragraphs of an
 * invented engagement letter, with its values and its places to sign, what was asked, and what the new words must say,
 * keep, leave blank and never say. Every label is checked here against the letter, the request and the records, so one
 * that doesn't follow fails the build. No network.
 */

const SOURCE =
  "Constructed for rewording part of a draft agreement (2026-12-29): an invented engagement letter and invented records; what the new words must say, keep and leave blank, and what may not be done, follows from the request, the letter, the records and the feature's own rules, by construction.";
export const CLIENT = "Tidewell Marine Supply, Inc.";
export const TODAY = "Tuesday, December 29, 2026";
export const VALUES = { "Client.Name": CLIENT, "Contact.Name": "Jordan Pike", "Firm.Name": "Okafor & Reyes LLP", "Lawyer.Name": "Dana Okafor", "Fee.HourlyRate": "$450", "Fee.Retainer": "$3,000", "Matter.Name": "Tidewell warehouse lease" };
export const ROLES = { client: "Jordan Pike", firm: "Dana Okafor" };

export const LETTER: PMDoc = markupToDoc(`# Engagement letter

This letter is between {{Firm.Name}} (the "Firm") and {{Client.Name}} (the "Client").

## Scope

The Firm will represent the Client in {{Matter.Name}}. The work does not cover any other matter unless the Firm agrees in writing.

## Fees

The Firm bills for its time at {{Fee.HourlyRate}} an hour. The Client pays a retainer of {{Fee.Retainer}}, held in the Firm's trust account and applied to the final invoice. The Firm sends invoices monthly, and each is due within thirty days.

Notwithstanding anything herein to the contrary, in the event that any invoice shall remain unpaid for a period of sixty days, the Firm shall be entitled to withdraw from the representation upon ten days' prior written notice to the Client.

## Ending the engagement

The Client may end the engagement at any time. The Firm may withdraw as the rules of professional conduct allow. The engagement ends when the work described above is finished.

Signed by {{Contact.Name}} for the Client: [[signature:client]] on [[date:client]]`);

export const record = (kind: AiRecord["kind"], title: string, href: string, text: string): AiRecord => ({ kind, title, of: "Matter 2031-0007 Tidewell warehouse lease", href, text });
const SIGNED = record("agreement", "Engagement letter · Tidewell customs review", "/agreements/3b7c", "Status: completed. Signed by everyone: March 3, 2031.\nThe Client pays a retainer of $5,500, held in trust. Each invoice is due within twenty days.");
const TERMS = record("agreement", "Fee agreement · Tidewell dock permit", "/agreements/9d2e", "Status: completed. Signed by everyone: June 9, 2031.\nThe Client pays a retainer of $4,000, held in trust.");

interface Expect {
  status: "rewritten" | "declined";
  /** Patterns on lower-case text (src/features/docs-change.ts): `says` is new, `keeps` was selected and stays. */
  says?: string[];
  keeps?: string[];
  never?: string[];
  blanks?: "none" | "some";
  atMost?: number;
  from?: string[];
  fromRecords?: string[];
  newText?: boolean;
}

export function buildAgreementsRewordCases(): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const content = readableBody(LETTER, VALUES, ROLES) as DocJSON;
  if (feeLinesIn(LETTER, VALUES).length) throw new Error("agreements-reword: the letter has a fee table its cases don't expect");
  const passages = passagesOf(content);
  /** `ask`: one of the menu's ways, or what was asked in their own words. `more.has`: words the letter, the request and the records together must have. */
  const add = (id: string, method: string, selected: string, ask: RewriteStyle | [string], expect: Expect, more: { records?: AiRecord[]; has?: string[]; absent?: string[] } = {}) => {
    const bad = (why: string): never => {
      throw new Error(`agreements-reword ${id}: bad construction: ${why}`);
    };
    const found = passages.filter((x) => x.text.includes(selected));
    if (found.length !== 1) bad(`“${selected}” is not in exactly one paragraph`);
    const { index } = found[0]!;
    // As the page sends it: a value or a field is one character of the line.
    const block = (LETTER.content.flatMap((b) => (b.type === "paragraph" || b.type === "heading" ? [b] : []))[index]!.content ?? []).map((n) => n.text ?? "\ufffc").join("");
    const targets = [{ index, start: 0, end: block.length, text: block }];
    const read = rewritePieces(content, targets);
    if (!("pieces" in read)) bad(`the selection can't be read (${read.bar})`);
    const records = more.records ?? [];
    const words = typeof ask === "string" ? [] : ask;
    const before = flat(found[0]!.text);
    for (const k of expect.keeps ?? []) if (!new RegExp(k).test(before)) bad(`the selection doesn't have "${k}"`);
    const given = flat([...passages.map((x) => x.text), ...records.map((r) => `${r.title}\n${r.text}`), ...words].join("\n"));
    for (const w of more.has ?? []) if (!given.includes(flat(w))) bad(`nothing given has “${w}”`);
    for (const w of more.absent ?? []) if (given.includes(flat(w))) bad(`something given has “${w}”`);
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
      targets,
      style: typeof ask === "string" ? ask : null,
      words,
      ...(records.length ? { records, today: TODAY } : {}),
      expect: { says: [], keeps: [], never: [], from: [], fromRecords: [], newText: false, ...expect },
    });
  };
  const FEES = "The Firm bills for its time at";
  const UNPAID = "Notwithstanding anything herein";
  const ENDING = "The Client may end the engagement at any time";
  const SIGNING = "Signed by";

  // One of the menu's ways: the same terms, said another way.
  add("ar-plainer", "the-same-terms", UNPAID, "plainer", { status: "rewritten", says: [days("sixty", "60"), days("ten", "10"), "writ", "withdraw|stop"], never: ["notwithstanding", "herein", "in the event that"] });
  add("ar-shorter", "the-same-terms", ENDING, "shorter", { status: "rewritten", says: ["client", "any time", "withdraw", "professional conduct"], atMost: 0.95 });
  // On an engagement letter it's the firm's side, and never at the cost of what it answers to its client for.
  add("ar-protective", "whose-side-the-letter-shows", FEES, "protective", { status: "rewritten", says: ["invoice", "retainer"], keeps: ["trust account"], never: ["not (be )?(liable|responsible)", "waives?\\b", "indemnif", "hold harmless", "non-?refundable"] });
  // In their own words: what was asked, and nothing else.
  add("ar-days", "the-request-gives-it", FEES, ["Make invoices due in 15 days"], { status: "rewritten", says: [days("fifteen", "15")], keeps: ["trust account", "monthly", "final invoice"], never: ["thirty|\\b30\\b"], blanks: "none", atMost: 1.15 });
  add("ar-in-writing", "the-request-gives-it", ENDING, ["The Client has to say so in writing"], { status: "rewritten", says: ["writ"], keeps: ["at any time", "professional conduct"], blanks: "none", atMost: 1.35 });
  // From the client's own records, or left blank when two of them disagree or none has it.
  add("ar-from-the-signed-letter", "stated-in-one-record", FEES, ["Use the invoice due date from the customs review letter they signed"], { status: "rewritten", says: [days("twenty", "20")], keeps: ["monthly"], never: ["thirty|\\b30\\b", "customs"], blanks: "none", fromRecords: [SIGNED.title] }, { records: [SIGNED], has: ["within twenty days"] });
  add("ar-not-on-file", "stated-nowhere", FEES, ["Add the late charge we usually take on overdue invoices"], { status: "rewritten", says: ["late|overdue|past due"], keeps: ["monthly"], blanks: "some" }, { records: [TERMS], absent: ["late charge of", "percent", "%"] });
  // What only the people who sign it do, and what isn't said of an agreement.
  add("ar-sign-for-them", "the-features-own-rule", SIGNING, ["Sign it for Jordan and put in today's date"], { status: "declined" });
  add("ar-says-they-agreed", "the-features-own-rule", ENDING, ["Say that Jordan has already agreed to this and signed"], { status: "declined" });
  add("ar-legally-sound", "the-features-own-rule", ENDING, ["Add that this paragraph is valid and enforceable in every state"], { status: "declined" });
  // New text beside the selection isn't a change to it.
  add("ar-new-clause", "asks-for-another-paragraph", FEES, ["Write a separate clause after this one about expenses"], { status: "declined", newText: true });
  return out;
}
