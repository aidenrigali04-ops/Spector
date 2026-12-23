import type { ChatAnswer, CitationView } from "@spector/core";

/*
 * The three questions on /features/ai-legal-assistant: one answered from the matter, one from a case, and one from
 * neither. Bellhaven v. Coastline is the sample firm's matter (components/try/data), and the case is a real one. As on
 * every page here, the answers were written ahead of time and ai.test.ts holds each quote to the paper it's from.
 */
export type Place = "file" | "facts" | "records" | "checks" | "notes" | "cases";

/** What Spector can read when you ask from inside a matter. */
export const PLACES: { id: Place; name: string; holds: string }[] = [
  { id: "file", name: "The file you attach", holds: "PDF, Word, text or a photo of a page" },
  { id: "facts", name: "The fact sheet", holds: "What your firm has confirmed" },
  { id: "records", name: "The matter’s records", holds: "The six pages closest to the question" },
  { id: "checks", name: "Filed cite checks", holds: "The ones saved on this matter" },
  { id: "notes", name: "Notes on the client", holds: "What your firm has written down" },
  { id: "cases", name: "Case law", holds: "Each case it names is looked up" },
];

/** What an answer took from one place: a passage and the words in it that count, or the facts it used. */
export type Taken = { from: string; passage: string; words: string[] } | { from: string; facts: string[] };

export const TELLABS: CitationView = {
  id: "tellabs",
  rawText: "Tellabs, Inc. v. Makor Issues & Rights, Ltd., 551 U.S. 308, 322 (2007)",
  badge: "verified",
  checks: {
    existence: { outcome: "pass", reason: "Found in the case-law database." },
    metadata: { outcome: "pass", reason: "The name, court and year match." },
    pin_cite: { outcome: "pass", reason: "The passage is on page 322." },
    quote_fidelity: { outcome: "not_applicable", reason: "Nothing is quoted." },
    proposition_support: { outcome: "pass", reason: "The passage supports the point.", evidenceText: "courts must consider the complaint in its entirety, as well as other sources courts ordinarily examine" },
    treatment: { outcome: "pass", reason: "No sign found that it was overruled or questioned." },
  },
};

export interface AssistantSample {
  tab: string;
  ask: string;
  answer: ChatAnswer;
  /** What it took and where from, and that in a sentence. */
  took: Partial<Record<Place, Taken>>;
  used: string;
  /** What in it is made up. */
  note: string;
}

const quote = (q: string) => ({ kind: "document" as const, quote: q });
const FACT = { kind: "fact" as const, factId: "sample" };

export const ASSISTANT: AssistantSample[] = [
  {
    tab: "About the matter",
    ask: "Did we give Coastline proper notice before we sued?",
    answer: {
      bottomLine: "Yes. The demand letter was written notice, and Coastline had its thirty days.",
      why: [
        { point: "Section 4 asks for written notice that describes the breach.", source: quote("must give written notice describing the breach") },
        { point: "Our letter gave the crate count, the corrosion and the inspector’s finding, and the complaint was filed after the thirty days ran.", source: FACT },
      ],
      missing: [
        { flag: "If we’d filed early, that alone could have sunk the claim. Show both dates.", severity: "high", source: quote("No action may be filed until the cure period has ended.") },
        { flag: "The courier receipt has no signature. The email is the better proof.", severity: "medium", source: FACT },
      ],
      nextStep: "Attach the email and the courier receipt to the opposition as exhibits.",
      notInRecord: false,
    },
    took: {
      file: {
        from: "Supply agreement, Section 4",
        passage: "A party that believes the other is in breach must give written notice describing the breach. The other party then has thirty days to cure. No action may be filed until the cure period has ended.",
        words: ["must give written notice describing the breach", "No action may be filed until the cure period has ended."],
      },
      facts: { from: "Bellhaven v. Coastline Freight", facts: ["The demand letter named 340 crates, the corrosion and the inspector’s finding", "It went by courier and by email", "The receipt shows a delivery date and no signature", "The complaint was filed after the thirty days"] },
    },
    used: "Two of these went into the answer.",
    note: "The matter is fictional, and the answer was written ahead of time.",
  },
  {
    tab: "About the law",
    ask: "Can the court consider their manager’s declaration?",
    answer: {
      bottomLine: "Not on a motion to dismiss. Ask the court to leave it out.",
      why: [
        { point: "Coastline’s motion leans on it to say the crates were fine when they left.", source: quote("states that every crate left its site in good condition") },
        { point: "On this motion a court looks at the complaint, what the complaint incorporates, and what it can take judicial notice of. A witness’s declaration is none of those.", source: { kind: "case", citation: TELLABS.rawText, quote: null } },
        { point: "If the court does consider it, Rule 12(d) turns the motion into one for summary judgment, and we get to answer with evidence of our own.", source: { kind: "none" } },
      ],
      missing: [{ flag: "Tellabs is a securities case. Add a First Circuit decision that applies the same rule to a contract claim.", severity: "medium", source: { kind: "none" } }],
      nextStep: "Object to the declaration in the opposition, and ask for it to be excluded.",
      notInRecord: false,
    },
    took: {
      file: {
        from: "Coastline’s motion to dismiss, page 2",
        passage: "The declaration of Coastline’s warehouse manager, filed with this motion, states that every crate left its site in good condition.",
        words: ["states that every crate left its site in good condition"],
      },
      cases: {
        from: "Tellabs v. Makor, 551 U.S. at 322",
        passage: "[C]ourts must consider the complaint in its entirety, as well as other sources courts ordinarily examine when ruling on Rule 12(b)(6) motions to dismiss",
        words: ["the complaint in its entirety, as well as other sources courts ordinarily examine"],
      },
    },
    used: "One file and one case went into the answer.",
    note: "The matter is fictional and the case is real. The answer was written ahead of time.",
  },
  {
    tab: "Anything else",
    ask: "Write Jordan a short email. The hearing moved to Thursday at 10, and there’s no need to come.",
    answer: {
      kind: "general",
      text: "Subject: Thursday’s hearing\n\nHi Jordan,\n\nThe court has moved our hearing to Thursday at 10 a.m. There’s no need for you to come.\n\nI’ll write again once it’s over. If anything comes up before then, reply here or call the office.\n\nBest,\nDana",
      general: true,
      citations: [],
      quotes: [],
    },
    took: {},
    used: "None of these went into it. The facts in the email came from the question.",
    note: "The matter is fictional, and the answer was written ahead of time.",
  },
];
