import "server-only";

/*
 * Which clauses a document has, among those with a guide of their own, and where. Most documents say them in plain
 * words ("this is the whole agreement"), so each is found by what it says.
 */
const SAYS: Record<string, { name: string; words: RegExp }> = {
  confidentiality: { name: "confidentiality clause", words: /^(?:## .*|\d+\.\d+ )Confidential(?:ity| Information)\b/ },
  integration: { name: "integration clause", words: /\b(?:entire|whole) agreement\b/i },
  "limitation-of-liability": { name: "limitation of liability clause", words: /^## .*\bLimit(?:s|ation)? o[fn] Liability|\btotal liability\b|\bliability is limited\b|\bneither party is liable for (?:more than|indirect|consequential|lost profits)/i },
  "liquidated-damages": { name: "liquidated damages clause", words: /\bliquidated damages\b/i },
  "non-disparagement": { name: "non-disparagement clause", words: /\bdisparag/i },
  severability: { name: "severability clause", words: /\b(?:unenforceable|invalid|cannot be enforced)\b.{0,90}\b(?:rest|remaining)\b/i },
};
/** Here confidentiality is a lawyer's own duty, or a clause is only talked about. */
const NOT_A_CONTRACT = new Set(["engagement-letter", "law-firm-employee-handbook", "contract-playbook"]);

export interface FoundClause {
  /** The guide's name in /clauses. */
  slug: string;
  name: string;
  /** The section it's in, when the document numbers them. */
  section?: string;
}

export function clausesIn(slug: string, source: string): FoundClause[] {
  if (NOT_A_CONTRACT.has(slug)) return [];
  let under: string | undefined;
  const blocks = source.split(/\n\s*\n/).map((b) => {
    const words = b.trim().replace(/\*\*/g, "");
    const own = /^(?:## )?((?:[A-Z]\.)?\d+(?:\.\d+)*)[. ]/.exec(words)?.[1];
    if (words.startsWith("## ")) under = own;
    return { words, section: own ?? under };
  });
  return Object.entries(SAYS).flatMap(([clause, { name, words }]) => {
    const found = blocks.find((b) => words.test(b.words));
    return found ? [{ slug: clause, name, section: found.section }] : [];
  });
}
