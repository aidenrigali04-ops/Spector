/**
 * The text of the law in our own database: the United States Code a section to a row, from the Office of the Law
 * Revision Counsel's bulk files. Implemented outside this package (`PostgresLawText` in `@spector/db`).
 */

/** The federal court rules: civil, appellate, evidence, criminal, bankruptcy. */
export type RuleSet = "frcp" | "frap" | "fre" | "frcrp" | "frbp";

/** Each set's name in full and as it is cited. Every rule is stored under the title "rules". */
export const RULE_SETS: Readonly<Record<RuleSet, { name: string; cited: string }>> = {
  frcp: { name: "the Federal Rules of Civil Procedure", cited: "Fed. R. Civ. P." },
  frap: { name: "the Federal Rules of Appellate Procedure", cited: "Fed. R. App. P." },
  fre: { name: "the Federal Rules of Evidence", cited: "Fed. R. Evid." },
  frcrp: { name: "the Federal Rules of Criminal Procedure", cited: "Fed. R. Crim. P." },
  frbp: { name: "the Federal Rules of Bankruptcy Procedure", cited: "Fed. R. Bankr. P." },
};
export const RULES_TITLE = "rules";
export const isRuleSet = (corpus: string): corpus is RuleSet => corpus in RULE_SETS;

/** A section named by a citation: "42 U.S.C. § 1983(b)(1)". */
export interface LawCitation {
  /** The United States Code, the Code of Federal Regulations, or one of the five sets of federal court rules. */
  corpus: "usc" | "cfr" | RuleSet;
  /** "42". */
  title: string;
  /** "1983", "2000e-2", "1396a"; for a regulation, its part and section: "1604.11". */
  section: string;
  /** The levels below the section, outermost first: ["b", "1"]. */
  subsections: string[];
  /** Written with "§§": the number may be a range of sections ("1331-1332"), of which the first is the one read. */
  range?: boolean;
}

/** What is loaded, and how current it is. */
export interface LawRelease {
  corpus: string;
  /** The publisher's name for it: for the Code, the release point, "119-162not155". */
  release: string;
  /** "YYYY-MM-DD": the law is current through this day. */
  through: string;
}

/** One section as its publisher prints it. */
export interface LawSection {
  corpus: string;
  title: string;
  section: string;
  heading: string;
  /** The law's words, one provision to a line; "" when the section is repealed, omitted or moved. */
  body: string;
  /** The acts it comes from. */
  credit: string;
  /** "", "repealed", "omitted", "transferred", "reserved". */
  status: string;
  chapter: string;
  titleName: string;
}

/** A section whose words hold a search's words. */
export interface LawTextHit {
  corpus: string;
  title: string;
  section: string;
  heading: string;
  titleName: string;
  /** The words of the section around the search's terms. */
  snippet: string;
}

export interface LawText {
  /**
   * The section a citation names. `sections` is empty when that body of law holds no such section as of its
   * release, and holds more than one only when the publisher prints more than one text for it (a version not yet
   * in effect), in the publisher's order. Null when the store cannot answer (not loaded, or the database failed).
   */
  section(cite: Pick<LawCitation, "corpus" | "title" | "section">): Promise<{ release: LawRelease; sections: LawSection[] } | null>;
  /**
   * The sections whose heading or words hold the query's words, best first; a section no longer in force is
   * left out. Null when the store cannot answer.
   */
  search(q: { query: string; corpus?: string; title?: string; limit?: number }): Promise<{ release: LawRelease; hits: LawTextHit[] } | null>;
}

const USC = /\b(\d{1,2})\s+U\.?\s?S\.?\s?C\.?(?:\s?[AS]\.?)?\s*(§{1,2}|[Ss]ec(?:tion|s)?\.?)?\s*(\d+[a-zA-Z]*(?:[-–]\d+[a-zA-Z]*)*)((?:\([a-zA-Z0-9]{1,5}\))*)/g;
// A regulation's number runs on without a space and may hold parentheses and hyphens of its own:
// "1604.11", "240.10b-5", "1.401(k)-1", "2590.715-2715A1", "4041A.21", "60-1.4".
const CFR = /\b(\d{1,2})\s+C\.?\s?F\.?\s?R\.?\s*(§{1,2}|[Ss]ec(?:tion|s)?\.?)?\s*(\d+[A-Za-z]?(?:-\d+)?\.[A-Za-z0-9().–-]*[A-Za-z0-9)])/g;
const LEVEL = /\(([a-zA-Z0-9]{1,5})\)$/;

interface Found {
  at: number;
  cite: LawCitation;
}

const plural = (mark: string | undefined) => mark === "§§" || /^secs/i.test(mark ?? "");

function uscFound(text: string): Found[] {
  const out: Found[] = [];
  for (const m of text.matchAll(USC)) {
    const title = String(Number(m[1]));
    if (title === "0" || Number(title) > 54) continue;
    out.push({
      at: m.index,
      cite: {
        corpus: "usc",
        title,
        section: m[3]!.replace(/–/g, "-").toLowerCase(),
        subsections: [...(m[4] ?? "").matchAll(/\(([a-zA-Z0-9]{1,5})\)/g)].map((s) => s[1]!),
        ...(plural(m[2]) ? { range: true } : {}),
      },
    });
  }
  return out;
}

function cfrFound(text: string): Found[] {
  const out: Found[] = [];
  for (const m of text.matchAll(CFR)) {
    const title = String(Number(m[1]));
    if (title === "0" || Number(title) > 50) continue;
    // The levels cited are the parentheses at the end; parentheses inside the number are the number's own.
    let section = m[3]!.replace(/–/g, "-");
    const subsections: string[] = [];
    for (let level = LEVEL.exec(section); level; level = LEVEL.exec(section)) {
      subsections.unshift(level[1]!);
      section = section.slice(0, level.index);
      // "(a)(1)-(2)" is a run of levels: what follows the hyphen is dropped and the first is read.
      if (/\)-$/.test(section)) {
        subsections.length = 0;
        section = section.slice(0, -1);
      }
    }
    if (!/\.[A-Za-z0-9]/.test(section)) continue;
    out.push({ at: m.index, cite: { corpus: "cfr", title, section: section.toLowerCase(), subsections, ...(plural(m[2]) ? { range: true } : {}) } });
  }
  return out;
}

/**
 * The United States Code sections a text cites, in order: "42 U.S.C. § 1983", "15 USC 78j(b)",
 * "42 U.S.C.A. § 2000e-2(a)(1)". Of "§§ 1981, 1983" only the first is read. A hyphen is kept, because the Code's
 * own numbers have them ("2000e-2", "78u-4"): a range ("§§ 1331-1332") reads as one number marked `range`, and
 * the caller tries the number before the hyphen when the Code has no such section. A parenthetical after a space
 * ("§ 1983 (2018)") is a year or a note, never a subsection.
 */
export function uscCitations(text: string): LawCitation[] {
  return uscFound(text).map((f) => f.cite);
}

/**
 * The Code of Federal Regulations sections a text cites, in order: "29 C.F.R. § 1604.11(a)", "29 CFR 825.220",
 * "26 C.F.R. § 1.401(k)-1(a)(2)". A citation to a whole part ("40 C.F.R. pt. 60") names no section and is not read.
 */
export function cfrCitations(text: string): LawCitation[] {
  return cfrFound(text).map((f) => f.cite);
}

// A rule's levels are letters or short numbers: "(2018)" after a rule is a year. A letter straight after the
// number ("71A") is another rule, which is not read.
const LEVELS = String.raw`((?:\((?:[a-zA-Z]{1,5}|\d{1,2})\))*)`;
const RULE_NUMBER = String.raw`(\d{1,4}(?:\.\d{1,2})?)(?![A-Za-z0-9])`;
// "Fed. R. Civ. P. 12(b)(6)", "Fed.R.Evid. 702", "FRCP 26(f)", "Federal Rule of Civil Procedure 56(a)".
const RULE_SHORT = new RegExp(String.raw`\bFed\.\s?R\.\s?(Civ|App|Evid|Crim|Bankr)\.(?:\s?P(?:roc)?\.)?\s*(?:Rule\s+)?${RULE_NUMBER}${LEVELS}`, "gi");
const RULE_INITIALS = new RegExp(String.raw`\b(FRCP|FRAP|FRE|FRCrP|FRBP)\s+(?:Rule\s+)?${RULE_NUMBER}${LEVELS}`, "g");
const RULE_LONG = new RegExp(String.raw`\bFederal\s+Rules?\s+of\s+(Civil|Appellate|Criminal|Bankruptcy)\s+Procedure\s+${RULE_NUMBER}${LEVELS}|\bFederal\s+Rules?\s+of\s+(Evidence)\s+${RULE_NUMBER}${LEVELS}`, "g");
const SET_OF: Readonly<Record<string, RuleSet>> = {
  civ: "frcp", civil: "frcp", frcp: "frcp",
  app: "frap", appellate: "frap", frap: "frap",
  evid: "fre", evidence: "fre", fre: "fre",
  crim: "frcrp", criminal: "frcrp", frcrp: "frcrp",
  bankr: "frbp", bankruptcy: "frbp", frbp: "frbp",
};

/** A federal court rule a text cites, with where it is written. */
export interface RuleCitationFound {
  start: number;
  end: number;
  cite: LawCitation;
}

/**
 * The federal court rules a text cites, in order, each with its place in the text. "Rule 12(b)(6)" alone names
 * no set of rules and is not read.
 */
export function ruleCitationsFound(text: string): RuleCitationFound[] {
  const out: RuleCitationFound[] = [];
  for (const pattern of [RULE_SHORT, RULE_INITIALS, RULE_LONG]) {
    for (const m of text.matchAll(pattern)) {
      const parts = m.slice(1).filter((p) => p !== undefined);
      const set = SET_OF[parts[0]!.toLowerCase()];
      if (!set) continue;
      // Only the bankruptcy rules have four digits: "Federal Rules of Evidence 2011" is a year.
      if (set !== "frbp" && Number(parts[1]) >= 1000) continue;
      out.push({
        start: m.index,
        end: m.index + m[0].length,
        cite: { corpus: set, title: RULES_TITLE, section: parts[1]!, subsections: [...(parts[2] ?? "").matchAll(/\(([a-zA-Z0-9]{1,5})\)/g)].map((s) => s[1]!) },
      });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The federal court rules a text cites, in order. */
export function ruleCitations(text: string): LawCitation[] {
  return ruleCitationsFound(text).map((f) => f.cite);
}

/** The citation a text opens with, when it opens with one: a citation further on is another's. */
export function lawCitationAtStart(text: string): LawCitation | undefined {
  const first = [...uscFound(text), ...cfrFound(text), ...ruleCitationsFound(text).map((f) => ({ at: f.start, cite: f.cite }))].sort((a, b) => a.at - b.at)[0];
  return first && first.at === text.search(/\S/) ? first.cite : undefined;
}

/** The statute, regulation and court-rule citations in a text, in the order they appear. */
export function lawCitations(text: string): LawCitation[] {
  return [...uscFound(text), ...cfrFound(text), ...ruleCitationsFound(text).map((f) => ({ at: f.start, cite: f.cite }))].sort((a, b) => a.at - b.at).map((f) => f.cite);
}

/** A citation as lawyers write it: "42 U.S.C. § 1983(b)(1)", "29 C.F.R. § 1604.11(a)". */
export function lawCitationText(cite: Pick<LawCitation, "title" | "section"> & { corpus?: LawCitation["corpus"]; subsections?: readonly string[] }): string {
  const levels = (cite.subsections ?? []).map((s) => `(${s})`).join("");
  if (cite.corpus && isRuleSet(cite.corpus)) return `${RULE_SETS[cite.corpus].cited} ${cite.section}${levels}`;
  return `${cite.title} ${cite.corpus === "cfr" ? "C.F.R." : "U.S.C."} § ${cite.section}${levels}`;
}

/** Where the publisher shows the section, for a reader to open. */
export function lawSectionUrl(cite: Pick<LawCitation, "title" | "section"> & { corpus?: LawCitation["corpus"] }): string {
  if (cite.corpus && isRuleSet(cite.corpus)) return "https://www.uscourts.gov/rules-policies/current-rules-practice-procedure";
  if (cite.corpus === "cfr") return `https://www.ecfr.gov/current/title-${encodeURIComponent(cite.title)}/section-${encodeURIComponent(cite.section)}`;
  return `https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title${encodeURIComponent(cite.title)}-section${encodeURIComponent(cite.section)}&num=0&edition=prelim`;
}
