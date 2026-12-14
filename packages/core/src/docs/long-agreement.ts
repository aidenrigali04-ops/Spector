import { bullets, heading, para, type DocJSON } from "./build";

/*
 * A long agreement for measuring the editor: `longAgreement(pages, seed)` is a master services
 * agreement about `pages` Letter pages long as the editor sets it (12pt serif, 1-inch margins), with
 * numbered articles and sections (heading numbering, `legal`), clauses in legal lists with
 * sub-clauses, and the odd bullet list. The same pages and seed always give the same document.
 * Tables join it with the table extension (Task 15), and footnotes with theirs (Task 17). The parties
 * are made up, on `.example` domains.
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

/** A master services agreement about `pages` pages long: the same pages and seed, the same text. */
export function longAgreement(pages: number, seed = 1): DocJSON {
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
    blocks.push(para(sentences(5)));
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
    blocks.push(para(sentences(4)));
    if (page % 5 === 2) blocks.push(bullets([clause(), clause()]));
  }
  return { type: "doc", attrs: { headingNumbering: "legal" }, content: blocks };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
