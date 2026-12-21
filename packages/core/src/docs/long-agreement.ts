import { bullets, footnote, heading, para, type DocJSON } from "./build";

/*
 * A long agreement for measuring the editor: `longAgreement(pages, seed)` is a master services
 * agreement about `pages` Letter pages long as the editor sets it (12pt serif, 1-inch margins), with
 * numbered articles and sections (heading numbering, `legal`), clauses in legal lists with
 * sub-clauses, the odd bullet list, and every fifth page a schedule table (a header row and four
 * rows) in place of its closing paragraph, about as tall. The same pages and seed always give the
 * same document. Each page's opening paragraph has a footnote (Task 17), one page in seven a note long enough to
 * run on; `{ footnotes: false }` builds the same text without them. The parties are made up, on `.example` domains.
 */

/**
 * About how many words one of the agreement's pages holds: the editor sets about that many of its words
 * (headings and lists among them) on a Letter page, so longAgreement(300) is about 300 pages on screen
 * (docs-performance.spec.ts prints how many).
 */
export const LONG_AGREEMENT_WORDS_PER_PAGE = 345;

const ARTICLES = [
  "Definitions",
  "Services",
  "Fees and payment",
  "Term and termination",
  "Confidentiality",
  "Intellectual property",
  "Warranties",
  "Indemnification",
  "Limitation of liability",
  "Insurance",
  "Compliance with laws",
  "Data protection",
  "Dispute resolution",
  "Notices",
  "Assignment",
  "Force majeure",
  "Governing law",
  "General provisions",
];

const SECTIONS = [
  "Scope",
  "Standards of performance",
  "Records and audit",
  "Changes",
  "Reporting",
  "Personnel",
  "Subcontractors",
  "Acceptance",
  "Remedies",
  "Survival",
  "Costs and expenses",
  "Cooperation",
];

const SENTENCES = [
  "The Provider shall perform the Services in a diligent and workmanlike manner, consistent with the standards generally observed in its industry.",
  "Each party shall comply with all laws, rules and regulations that apply to its performance under this Agreement.",
  "The Client shall pay each undisputed invoice within thirty days after the date on which it receives that invoice.",
  "Any amount not paid when due shall bear interest at the lesser of one percent per month and the highest rate the law allows.",
  "Neither party shall disclose the other party's Confidential Information to any third party without that party's prior written consent.",
  "The obligations in this Section survive the expiry or termination of this Agreement for a period of five years.",
  "The Provider shall keep complete and accurate records of the Services and make them available to the Client on reasonable notice.",
  "Either party may terminate this Agreement on written notice if the other party commits a material breach that it fails to cure within thirty days.",
  "Nothing in this Agreement limits either party's liability for fraud, gross negligence or wilful misconduct.",
  "The Client may request changes to the scope of the Services by a written change order signed by both parties.",
  "All notices under this Agreement shall be in writing and delivered by hand, by courier or by email to the addresses set out above.",
  "This Agreement is governed by the laws of the State of New York, without regard to its conflict of laws rules.",
  "No failure or delay by either party in exercising any right under this Agreement operates as a waiver of that right.",
  "The Provider shall maintain insurance with reputable insurers in the amounts and of the kinds that a prudent provider of similar services would carry.",
  "Each party shall promptly notify the other of any event that is likely to delay its performance of its obligations.",
  "Any dispute arising out of or relating to this Agreement shall first be referred to the parties' senior representatives for resolution.",
  "The Client owns all right, title and interest in the Deliverables, subject to the Provider's rights in its pre-existing materials.",
  "The Provider shall not subcontract any part of the Services without the Client's prior written consent, which shall not be unreasonably withheld.",
  "If any provision of this Agreement is held invalid, the remaining provisions continue in full force and effect.",
  "This Agreement may be executed in counterparts, each of which is an original and all of which together are one instrument.",
];

const CLAUSE_STARTS = [
  "the Provider shall",
  "the Client shall",
  "each party shall",
  "neither party shall",
  "the Provider may",
];

const CLAUSE_ENDS = [
  "deliver the reports described in Schedule A on or before the fifth business day of each month",
  "give the other party reasonable access to its premises, systems and personnel during normal business hours",
  "use commercially reasonable efforts to mitigate any loss arising from a breach of this Agreement",
  "keep all Confidential Information secure and use it only for the purposes of this Agreement",
  "promptly correct any defect in the Deliverables of which it becomes aware",
  "assign this Agreement to an affiliate on written notice to the other party",
  "provide such further documents and assistance as the other party reasonably requests",
  "pay all taxes imposed on it in connection with this Agreement, other than taxes on the other party's income",
];

const DELIVERABLES = [
  "Monthly service report",
  "Quarterly audit pack",
  "Security review",
  "Transition plan",
  "Recovery test",
  "Staff training",
  "Change log",
];
const DUE = ["Day 30", "Day 60", "Day 90", "Day 180", "Day 365"];
const FEES = ["$4,500", "$7,250", "$12,000", "$18,750", "$26,400", "$31,000"];

/** Schedule A for a page: what's delivered, when and for what fee. Drawn from the page, not the seed. */
function schedule(page: number): DocJSON {
  const cell = (type: "tableHeader" | "tableCell", text: string): DocJSON => ({
    type,
    content: [para(text)],
  });
  const row = (type: "tableHeader" | "tableCell", texts: string[]): DocJSON => ({
    type: "tableRow",
    content: texts.map((text) => cell(type, text)),
  });
  return {
    type: "table",
    content: [
      row("tableHeader", ["Deliverable", "Due", "Fee"]),
      ...[0, 1, 2, 3].map((i) =>
        row("tableCell", [
          DELIVERABLES[(page + i) % DELIVERABLES.length]!,
          DUE[(page + i) % DUE.length]!,
          FEES[(page * 3 + i) % FEES.length]!,
        ]),
      ),
    ],
  };
}

/** Short notes to the agreement's sections, and the longer ones every seventh page, which may run on. */
const NOTES = [
  "See Schedule A for the deliverables and their fees.",
  "As amended by the First Amendment dated March 3, 2026.",
  "Defined in Section 1.1.",
  "Notices go to the addresses in Section 14.2.",
  "Subject to the cap in Section 9.4.",
];
const LONG_NOTE = [
  "The parties agreed this wording after the review meeting of February 12, 2026, and it replaces the draft circulated on January 30.",
  "Where this section and a statement of work disagree, this section controls unless the statement of work names this section and says otherwise.",
  "Nothing here limits either party's rights under the confidentiality obligations in Article 7, which survive as that article provides.",
].join(" ");

/** The footnote for a page's opening paragraph: drawn from the page, not the seed, so the text is the same without. */
function noteFor(page: number): DocJSON {
  return footnote(page % 7 === 3 ? LONG_NOTE : NOTES[page % NOTES.length]!);
}

/** A seeded generator (mulberry32): the same seed always gives the same numbers. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LEGAL = { scheme: "legal" } as const;

/**
 * A master services agreement about `pages` pages long: the same pages and seed, the same text. Each page's opening
 * paragraph has a footnote, one in seven a long one, unless `footnotes` is false; the text is the same either way.
 */
export function longAgreement(
  pages: number,
  seed = 1,
  { footnotes = true }: { footnotes?: boolean } = {},
): DocJSON {
  const rand = mulberry32(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const sentences = (n: number) => Array.from({ length: n }, () => pick(SENTENCES)).join(" ");
  const clause = () => `${capitalize(pick(CLAUSE_STARTS))} ${pick(CLAUSE_ENDS)}.`;
  const item = (text: string, ...nested: DocJSON[]): DocJSON => ({
    type: "listItem",
    content: [para(text), ...nested],
  });

  const blocks: DocJSON[] = [
    {
      type: "paragraph",
      attrs: { namedStyle: "title" },
      content: [{ type: "text", text: "Master services agreement" }],
    },
    {
      type: "paragraph",
      attrs: { namedStyle: "subtitle" },
      content: [
        {
          type: "text",
          text: "Between Northwind Example Holdings LLC (northwind.example) and Harbor Example Logistics Inc. (harbor.example)",
        },
      ],
    },
    para(sentences(2)),
  ];
  for (let page = 0; page < pages; page++) {
    if (page % 4 === 0) blocks.push(heading(1, ARTICLES[(page / 4) % ARTICLES.length]!));
    blocks.push(heading(2, pick(SECTIONS)));
    const opening = sentences(5);
    blocks.push(footnotes ? para(opening, noteFor(page)) : para(opening));
    blocks.push({
      type: "orderedList",
      attrs: LEGAL,
      content: [
        item(`${clause()} ${clause()}`),
        item(`${clause()} In particular:`, {
          type: "orderedList",
          attrs: LEGAL,
          content: [item(clause()), item(clause())],
        }),
        item(`${clause()} ${sentences(1)}`),
        item(clause()),
      ],
    });
    // The closing paragraph is drawn every page, so the text after a schedule is the same as without.
    const closing = para(sentences(4));
    blocks.push(page % 5 === 4 ? schedule(page) : closing);
    if (page % 5 === 2) blocks.push(bullets([clause(), clause()]));
  }
  return { type: "doc", attrs: { headingNumbering: "legal" }, content: blocks };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
