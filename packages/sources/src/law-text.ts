/**
 * The text of the law in our own database: the United States Code a section to a row, from the Office of the Law
 * Revision Counsel's bulk files. Implemented outside this package (`PostgresLawText` in `@spector/db`).
 */

/** A section named by a citation: "42 U.S.C. § 1983(b)(1)". */
export interface LawCitation {
  /** The United States Code, or the Code of Federal Regulations. */
  corpus: "usc" | "cfr";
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

/** The statute and regulation sections a text cites, in the order they appear. */
export function lawCitations(text: string): LawCitation[] {
  return [...uscFound(text), ...cfrFound(text)].sort((a, b) => a.at - b.at).map((f) => f.cite);
}

/** A citation as lawyers write it: "42 U.S.C. § 1983(b)(1)", "29 C.F.R. § 1604.11(a)". */
export function lawCitationText(cite: Pick<LawCitation, "title" | "section"> & { corpus?: LawCitation["corpus"]; subsections?: readonly string[] }): string {
  return `${cite.title} ${cite.corpus === "cfr" ? "C.F.R." : "U.S.C."} § ${cite.section}${(cite.subsections ?? []).map((s) => `(${s})`).join("")}`;
}

/** Where the publisher shows the section, for a reader to open. */
export function lawSectionUrl(cite: Pick<LawCitation, "title" | "section"> & { corpus?: LawCitation["corpus"] }): string {
  if (cite.corpus === "cfr") return `https://www.ecfr.gov/current/title-${encodeURIComponent(cite.title)}/section-${encodeURIComponent(cite.section)}`;
  return `https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title${encodeURIComponent(cite.title)}-section${encodeURIComponent(cite.section)}&num=0&edition=prelim`;
}
