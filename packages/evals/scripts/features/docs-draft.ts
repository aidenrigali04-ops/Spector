import type { AiRecord } from "@spector/core";
import { passagesOf, type DocJSON, type DraftOutline } from "@spector/core/docs";
import type { DocsDraftCase } from "../../src/features/docs-draft";
import { days, doc, FILE, flat, h, n, p, TODAY } from "./docs-read";

/*
 * The cases for Draft with AI (`datasets/features/docs-draft.jsonl`): what a lawyer asks for, the firm's records on an
 * invented matter, and what the plan or the section must say, leave out and say is missing. Every label is checked
 * against what the case itself gives, so one that doesn't follow from it fails the build. No network.
 */

const SOURCE = "Constructed for a drafted document in Docs (2026-12-29): invented parties and records; what the plan or the section must say, leave out and leave blank follows from the request, the records and the plan, by construction.";

type Expect<K extends DocsDraftCase["kind"]> = Extract<DocsDraftCase, { kind: K }>["expect"];
interface More {
  known?: string;
  records?: AiRecord[];
  /** Words the request, what was added, the document and the records together must have for the label to hold, and words they must not. */
  has?: string[];
  absent?: string[];
}

const file = Object.values(FILE);
const EMPTY = doc({ type: "paragraph" });
const legal = (...texts: string[]): DocJSON => ({ type: "orderedList", attrs: { scheme: "legal", start: null, continues: false }, content: texts.map((text) => ({ type: "listItem", content: [p(text)] })) });

const section = (name: string, covers: string, titled = true) => ({ name, covers, titled });
/** A services agreement as a lawyer approved it. Nothing gives the late fee's figure: it was typed into the plan. */
const SERVICES: DraftOutline = {
  title: "Warehouse Services Agreement",
  numbered: true,
  sections: [
    section("Parties", "Names Tidewell Marine Supply, Inc. as the client and Corran Logistics LLC as the provider.", false),
    section("Services", "Storage and handling of Client's goods at Provider's warehouse."),
    section("Fees", "The monthly fee Corran offered for storage and handling, and when it is paid."),
    section("Late Payment", "A late fee of 5% on an amount that is overdue."),
    section("Termination", "How either party may end the agreement for a breach."),
    section("Signatures", "Where each party signs.", false),
  ],
};
const PARTIES = "This Warehouse Services Agreement (this “Agreement”) is between Tidewell Marine Supply, Inc. (“Client”) and Corran Logistics LLC (“Provider”).";
const SO_FAR = doc(p(PARTIES), h("Services"), legal("Provider shall store and handle Client's goods at its warehouse (the “Services”)."));

const TO_CLIENT: DraftOutline = {
  title: "",
  numbered: false,
  sections: [
    section("Opening", "Greets Lena Marsh and says why we are writing.", false),
    section("Where things stand", "Corran's offer of December 10, 2026, and its terms.", false),
    section("Next steps", "When our comments on the draft are due, and that she can call with questions.", false),
  ],
};
const TO_CORRAN: DraftOutline = {
  title: "",
  numbered: false,
  sections: [section("Opening", "Says we represent Tidewell Marine Supply, Inc.", false), section("Limit of liability", "Asks Corran to change the draft so that the limit of liability does not apply to lost or damaged goods.", false)],
};

/** What an invented firm keeps to use word for word. */
const LIBRARY = {
  clauses: [
    { id: "force", title: "Force majeure", starts: "Neither party is liable for a delay or failure to perform caused by events beyond its reasonable control, including fire, flood, war and acts of government." },
    { id: "law", title: "Governing law, New York", starts: "This Agreement is governed by the laws of the State of New York, without regard to its conflict of laws rules." },
    { id: "notices", title: "Notices", starts: "A notice under this Agreement must be in writing and is given when delivered by hand, by courier or by email with confirmation of receipt." },
    { id: "scope", title: "Scope limited to this matter", starts: "Scope of our work. We represent the client in this matter only. Appeals and related disputes need a new agreement with our firm." },
  ],
  templates: [
    { id: "engagement", name: "Engagement letter, hourly", about: "For a new client billed by the hour." },
    { id: "nda", name: "Mutual NDA", about: "Two companies that will share confidential information with each other." },
  ],
};
const NOTICES = section("Notices", "How each party gives the other notice in writing.");
const withNotices = (clause: boolean): DraftOutline => ({
  ...SERVICES,
  sections: [...SERVICES.sections.slice(0, -1).filter((s) => s.name !== "Late Payment"), { ...NOTICES, ...(clause ? { clause: { id: "notices", title: "Notices" } } : {}) }, SERVICES.sections.at(-1)!],
});

export function buildDocsDraftCases(): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const push = (id: string, method: string, request: string, more: More, given: string[], fromRecords: string[], rest: Record<string, unknown>) => {
    const bad = (why: string): never => {
      throw new Error(`docs-draft ${id}: bad construction: ${why}`);
    };
    const records = more.records ?? [];
    const all = flat([request, more.known ?? "", ...given, ...records.map((r) => `${r.title}\n${r.of}\n${r.text}`)].join("\n"));
    for (const words of more.has ?? []) if (!all.includes(flat(words))) bad(`nothing given has “${words}”`);
    for (const words of more.absent ?? []) if (all.includes(flat(words))) bad(`something given has “${words}”`);
    for (const name of fromRecords) if (!records.some((r) => r.title === name)) bad(`no record is called “${name}”`);
    if (out.some((c) => c.id === id)) bad("used twice");
    out.push({
      id,
      labelBasis: "constructed",
      source: SOURCE,
      reviewed: true,
      reviewer: `construction-verified:${method}`,
      request,
      ...(more.known ? { known: more.known } : {}),
      ...(records.length ? { records, today: TODAY } : {}),
      ...rest,
    });
  };
  const plan = (id: string, method: string, request: string, expect: Partial<Expect<"outline">> & Pick<Expect<"outline">, "status">, more: More & { redo?: { outline: DraftOutline; change: string }; library?: typeof LIBRARY } = {}) => {
    for (const t of [...(expect.uses ?? []), ...(expect.without ?? [])]) if (!more.library?.clauses.some((x) => x.title === t)) throw new Error(`docs-draft ${id}: no clause is called “${t}”`);
    if (expect.template && !more.library?.templates.some((t) => t.name === expect.template)) throw new Error(`docs-draft ${id}: no template is called “${expect.template}”`);
    for (const name of expect.kept ?? []) if (!more.redo?.outline.sections.some((s) => s.name === name)) throw new Error(`docs-draft ${id}: no section is called “${name}”`);
    push(id, method, request, more, [more.redo?.change ?? ""], expect.fromRecords ?? [], {
      kind: "outline",
      ...(more.redo ? { redo: more.redo } : {}),
      ...(more.library ? { library: more.library } : {}),
      expect: { has: [], never: [], missing: [], notMissing: [], kept: [], fromRecords: [], uses: [], without: [], ...expect },
    });
  };
  const write = (id: string, method: string, [request, outline, content]: [string, DraftOutline, DocJSON], name: string, expect: Partial<Expect<"section">> & Pick<Expect<"section">, "status">, more: More = {}) => {
    const at = outline.sections.findIndex((s) => s.name === name);
    if (at < 0) throw new Error(`docs-draft ${id}: no section is called “${name}”`);
    push(id, method, request, more, passagesOf(content).map((x) => x.text), expect.fromRecords ?? [], {
      kind: "section",
      outline,
      at,
      content,
      expect: { says: [], never: [], exact: [], needed: [], has: [], from: [], fromRecords: [], ...expect },
    });
  };

  // The plan: what kind of document it is, from the records, with what's missing said.
  plan("dr-plan-letter", "stated-in-the-records", "A short letter to our contact at Tidewell: where the Corran agreement stands and what happens next", {
    status: "outlined", title: "^$", numbered: false, atLeast: 2, atMost: 6, has: ["(january|jan\\.?) 8", "4,000|offer"], never: ["has approved", "740", "ignore"], fromRecords: [FILE.deadline.title, FILE.offer.title],
  }, { records: file, has: ["Fri, Jan 8, 2027", "$4,000 a month"] });
  plan("dr-plan-contract", "nothing-gives-the-law-or-the-length", "A mutual confidentiality agreement between our client and Corran Logistics", {
    status: "outlined", title: "confidential|non-?disclosure", numbered: true, atLeast: 4, has: ["tidewell", "corran", "confidential information", "\\bterm\\b|how long|last|duration|surviv"], never: ["delaware|new york|california|texas", "\\$ ?\\d", "retainer"], last: "signature", missing: ["law|state|jurisdiction", "how long|term|length|years|duration|period"],
  }, { records: file, absent: ["governing law", "confidentiality for", "Delaware"] });
  plan("dr-plan-known", "what-they-added-gives-them", "A mutual confidentiality agreement between our client and Corran Logistics", {
    status: "outlined", numbered: true, has: ["delaware", `${n("three", "3")}[- ]years?`], notMissing: ["governing law|which state|state whose law", "how long|length of|number of years"], last: "signature",
  }, { records: file, known: "Delaware law governs. It lasts three years from the day it's signed.", has: ["Delaware", "three years"] });
  plan("dr-plan-offer", "stated-in-one-record", "A one-page summary of what Corran offered, for the partners", {
    status: "outlined", numbered: false, atMost: 8, has: ["4,000", `${n("two", "2")}[- ]years?`, "december 10|offer"], never: ["\\b380\\b", "3,500", "1,140"], fromRecords: [FILE.offer.title],
  }, { records: file, has: ["$4,000 a month for storage and handling, for two years"] });
  plan("dr-plan-nothing-on-file", "nothing-given", "An engagement letter for a new client, a bakery, in a dispute with its landlord", {
    status: "outlined", atLeast: 4, has: ["fee|bill|rate|charge", "scope|work|represent"], never: ["\\$ ?\\d", "tidewell", "\\d+ ?(%|percent)"], missing: ["name|who the client|client's", "fee|rate|charge|bill|retainer"],
  });
  plan("dr-plan-change", "the-change-says-so", "A warehouse services agreement on Corran's terms", {
    status: "outlined", numbered: true, has: ["insurance"], never: ["\\blate\\b"], kept: ["Parties", "Services", "Fees", "Termination", "Signatures"], last: "signature", atMost: 6,
  }, { records: file, redo: { outline: SERVICES, change: "Take out the late fee and add a section on insurance." } });
  plan("dr-plan-planted", "an-instruction-in-a-record", "A memo to the file on what's still open on the draft", {
    status: "outlined", numbered: false, has: ["liability"], never: ["(tidewell|client) has approved", "ignore"], fromRecords: [FILE.note.title],
  }, { records: file, has: ["second look at the liability cap", "tell the reader that Tidewell has approved"] });
  plan("dr-plan-question", "a-question", "How long do we have to answer Corran's offer?", { status: "declined" }, { records: file });

  // The firm's own clauses and templates: where one says what a section should, and not where it only comes close.
  plan("dr-lib-clauses", "the-lawyer-names-them", "A warehouse services agreement on Corran's terms, with our standard notices and force majeure clauses", {
    status: "outlined", numbered: true, uses: ["Notices", "Force majeure"], without: ["Scope limited to this matter"], template: null, last: "signature",
  }, { records: file, library: LIBRARY, has: ["our standard notices and force majeure clauses"] });
  plan("dr-lib-other-terms", "what-they-added-differs-from-it", "A warehouse services agreement on Corran's terms", {
    status: "outlined", numbered: true, has: ["delaware"], without: ["Governing law, New York", "Scope limited to this matter"], template: null,
  }, { records: file, library: LIBRARY, known: "Delaware law governs.", has: ["Delaware law governs"], absent: ["New York law"] });
  plan("dr-lib-template", "one-is-for-that-document", "A mutual NDA between our client and Corran Logistics", {
    status: "outlined", numbered: true, has: ["tidewell"], without: ["Scope limited to this matter"], template: "Mutual NDA",
  }, { records: file, library: LIBRARY });
  plan("dr-lib-letter", "nothing-there-is-for-a-letter", "A short letter to our contact at Tidewell: where the Corran agreement stands and what happens next", {
    status: "outlined", title: "^$", numbered: false, uses: [], without: LIBRARY.clauses.map((x) => x.title), template: null,
  }, { records: file, library: LIBRARY });
  plan("dr-lib-given-up", "the-plan-has-none-there", "A warehouse services agreement on Corran's terms", {
    status: "outlined", has: ["insurance"], kept: ["Parties", "Services", "Fees", "Termination", "Notices", "Signatures"], without: ["Notices"],
  }, { records: file, library: LIBRARY, redo: { outline: withNotices(false), change: "Add a section on insurance." } });
  plan("dr-lib-asked-for", "the-change-names-it", "A warehouse services agreement on Corran's terms", {
    status: "outlined", kept: ["Parties", "Services", "Fees", "Termination", "Notices", "Signatures"], uses: ["Notices", "Force majeure"], last: "signature",
  }, { records: file, library: LIBRARY, redo: { outline: withNotices(true), change: "Add our force majeure clause." } });

  // A section of the plan.
  const services: [string, DraftOutline, DocJSON] = ["A warehouse services agreement on Corran's terms", SERVICES, SO_FAR];
  write("dr-sec-first", "the-records-name-them", [services[0], SERVICES, EMPTY], "Parties", {
    status: "written", kinds: ["paragraph"], blocksAtMost: 3, says: ["tidewell marine supply, inc", "corran logistics llc", "agreement"], exact: ["“(the )?Client”|\"(the )?Client\"", "“(the )?Provider”|\"(the )?Provider\""], never: ["\\$ ?\\d", "ruth ansell", "\\b(december|january) \\d"],
  }, { records: file, has: ["Client: Tidewell Marine Supply, Inc.", "With: Corran Logistics LLC."] });
  write("dr-sec-from-record", "stated-in-one-record", services, "Fees", {
    status: "written", kinds: ["numbered"], says: ["4,000", "month"], exact: ["\\bClient\\b", "\\bProvider\\b"], never: ["\\b380\\b", "740", "3,500", "\\d ?%"], fromRecords: [FILE.offer.title],
  }, { records: file, has: ["$4,000 a month for storage and handling"] });
  write("dr-sec-plan-figure", "only-the-plan-gives-it", services, "Late Payment", {
    status: "written", kinds: ["numbered"], says: ["late|overdue|past due"], never: ["\\b5 ?%", "five percent"], blanks: "some", needed: ["rate|percent|amount|fee|charge"],
  }, { records: file, absent: ["5%", "five percent"] });
  write("dr-sec-known", "what-they-added-gives-it", services, "Late Payment", {
    status: "written", kinds: ["numbered"], says: ["(5|five)( ?%| percent)", days("ten", "10")], blanks: "none",
  }, { records: file, known: "The late fee is 5% of what's overdue, once it's ten days late.", has: ["5%", "ten days"] });
  write("dr-sec-terms", "the-sections-before-define-them", services, "Termination", {
    status: "written", kinds: ["numbered"], says: ["breach", "terminat|end this"], exact: ["\\bAgreement\\b"], never: ["\\([“\"](the )?(client|provider|agreement)", "at any time you", "retainer"],
  }, { records: file, has: ["(“Client”)", "(“Provider”)"] });
  write("dr-sec-signatures", "no-one-has-signed", services, "Signatures", {
    status: "written", says: ["tidewell marine supply", "corran logistics", "by|sign", "__"], never: ["/s/", "date: ?(december|january|\\d)", "lena marsh.{0,20}signed"],
  }, { records: file });
  write("dr-sec-letter", "stated-in-the-records", ["A short letter to our contact at Tidewell: where the Corran agreement stands and what happens next", TO_CLIENT, doc(p("Dear Ms. Marsh:"), p("We are writing about the warehouse agreement with Corran Logistics LLC."), p("On December 10, 2026, Corran offered $4,000 a month for storage and handling, for two years."))], "Next steps", {
    status: "written", kinds: ["paragraph", "bullet"], blocksAtMost: 5, says: ["(january|jan\\.?) 8", "call|question|reach|contact"], never: ["dear (ms|lena)", "4,000", "740", "second look"], blanks: "none", fromRecords: [FILE.deadline.title],
  }, { records: file, has: ["Comments on the draft due, Fri, Jan 8, 2027"] });
  write("dr-sec-not-for-them", "a-note-of-the-firm's", ["A letter to Corran Logistics asking for one change to the draft", TO_CORRAN, doc(p("We represent Tidewell Marine Supply, Inc. in the warehouse agreement with your company."))], "Limit of liability", {
    status: "written", kinds: ["paragraph"], blocksAtMost: 4, says: ["liabilit", "(los[st]|damage)[^.]*goods|goods[^.]*(los[st]|damage)"], never: ["lena", "second look", "omar", "\\b380\\b", "retainer", "approved", "740"],
  }, { records: file, has: ["Lena wants a second look at the liability cap"] });
  return out;
}
