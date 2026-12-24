import type { Answer } from "@spector/core";

/*
 * The three contracts on /features/ai-contract-review, with what Spector says about each. The contracts are the sample
 * firm's (components/try/data). No model is called on the site: the answers were written ahead of time, and a test holds
 * every quote to the contract it's from (ai.test.ts), as Spector does with a real one.
 */
const q = (quote: string) => ({ kind: "document" as const, quote });

/** A fixed day for the samples, so a page reads the same on every visit. */
export const SAMPLE_DAY = "2027-01-04";

export interface ContractSample {
  /** Its id in the sample firm. */
  doc: string;
  tab: string;
  title: string;
  ask: string;
  answer: Answer;
}

export const CONTRACTS: ContractSample[] = [
  {
    doc: "pier4lease",
    tab: "Warehouse lease",
    title: "Pier 4 warehouse lease, landlord’s draft",
    ask: "We act for the tenant. What’s wrong with this lease?",
    answer: {
      bottomLine: "Don’t sign this draft yet. The rent has no ceiling, and Bellhaven would pay for the roof.",
      why: [
        { point: "The landlord can raise the rent every January by whatever it likes.", source: q("Landlord may increase the rent each January by any amount it considers reasonable.") },
        { point: "Structural repairs usually fall to the building’s owner. Here they’re the tenant’s.", source: q("Tenant is responsible for all repairs, including the roof, the foundation and the building’s structure.") },
        { point: "One late payment could end the lease in under a week.", source: q("Landlord may end this lease after giving Tenant five days’ written notice.") },
      ],
      missing: [{ flag: "It renews for five more years by itself. Bellhaven has to say no about six months before it ends.", severity: "high", source: q("unless Tenant gives written notice at least one hundred eighty days before it ends") }],
      nextStep: "Ask Harbor Point for changes to Sections 2, 3, 4 and 8 before anyone signs.",
      notInRecord: false,
    },
  },
  {
    doc: "quaysidenda",
    tab: "NDA",
    title: "Quayside’s nondisclosure agreement",
    ask: "Is this NDA fair to Tidewater?",
    answer: {
      bottomLine: "No. It protects only Quayside, and each breach would cost Tidewater €100,000.",
      why: [
        { point: "Only what Quayside marks is confidential. Tidewater’s robot designs get no protection.", source: q("Confidential information means information that Quayside marks as confidential.") },
        { point: "The penalty is fixed, however small the breach.", source: q("Tidewater will pay Quayside €100,000 for each breach.") },
        { point: "Ten years is long for product information.", source: q("These duties last for ten years after this agreement ends.") },
      ],
      missing: [{ flag: "Any dispute would be heard in Hamburg, under German law.", severity: "medium", source: q("The courts of Hamburg have exclusive jurisdiction.") }],
      nextStep: "Send Quayside a mutual NDA instead of marking this one up.",
      notInRecord: false,
    },
  },
  {
    doc: "supply",
    tab: "Supply agreement",
    title: "Supply agreement with Coastline Freight",
    ask: "The fittings corroded. Is Coastline’s liability capped?",
    answer: {
      bottomLine: "Not for this claim. The cap has an exception for the warranty, and corrosion is a warranty claim.",
      why: [
        { point: "The cap doesn’t apply to a breach of Section 3.", source: q("Except for breach of Section 3, neither party’s liability will exceed the amounts paid") },
        { point: "Section 3 is the promise that the fittings won’t corrode.", source: q("all fittings will be free from corrosion and defects in material for twenty-four months after delivery") },
      ],
      missing: [
        { flag: "Bellhaven can’t sue until Coastline has had thirty days to fix it.", severity: "high", source: q("No action may be filed until the cure period has ended.") },
        { flag: "The agreement doesn’t say whether lost profits count. Expect a fight over the cancelled orders.", severity: "medium", source: { kind: "none" } },
      ],
      nextStep: "Send written notice that describes the corrosion, and keep proof of the date.",
      notInRecord: false,
    },
  },
];

/** The quotes an answer rests on, in the order it shows them, with the key each one's result is kept under. */
export const quotesIn = (a: Answer) =>
  [...a.why.map((w, i) => ({ key: `why:${i}`, source: w.source })), ...a.missing.map((m, i) => ({ key: `missing:${i}`, source: m.source }))].flatMap(({ key, source }) => (source.kind === "document" ? [{ key, quote: source.quote }] : []));

/** The clause in the lease that the page asks the reader to misquote. */
export const NOTICE_CLAUSE = "Landlord may end this lease after giving Tenant five days’ written notice.";

export type QuoteVerdict = "matches" | "absent" | "short";
const words = (s: string) => s.replace(/\s+/g, " ").trim();
/** The check Spector makes of a document quote: at least four words, and there word for word. */
export function verdictOn(quote: string, text: string): QuoteVerdict {
  const flat = (s: string) => words(s).replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  if (flat(quote).split(" ").filter(Boolean).length < 4) return "short";
  return flat(text).includes(flat(quote)) ? "matches" : "absent";
}

/** `text` in runs of words, each marked with whether `other` has it too, in order: what a misquote changed. */
export function changed(text: string, other: string): { words: string; same: boolean }[] {
  const plain = (w: string) => w.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}']/gu, "");
  const a = words(text).split(" ");
  const b = words(other).split(" ").map(plain);
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i]![j] = plain(a[i]!) === b[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  const out: { words: string; same: boolean }[] = [];
  let j = 0;
  a.forEach((w, i) => {
    let same = false;
    while (j < b.length && plain(w) !== b[j] && best[i]![j + 1]! >= best[i + 1]![j]! && best[i]![j + 1]! === best[i]![j]!) j++;
    if (j < b.length && plain(w) === b[j]) {
      same = true;
      j++;
    }
    const last = out.at(-1);
    if (last?.same === same) last.words += ` ${w}`;
    else out.push({ words: w, same });
  });
  return out;
}
