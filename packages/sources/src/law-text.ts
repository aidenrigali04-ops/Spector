/**
 * The text of the law in our own database: the United States Code a section to a row, from the Office of the Law
 * Revision Counsel's bulk files. Implemented outside this package (`PostgresLawText` in `@spector/db`).
 */

/** A section named by a citation: "42 U.S.C. § 1983(b)(1)". */
export interface LawCitation {
  corpus: "usc";
  /** "42". */
  title: string;
  /** "1983", "2000e-2", "1396a". */
  section: string;
  /** The levels below the section, outermost first: ["b", "1"]. */
  subsections: string[];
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

const USC = /\b(\d{1,2})\s+U\.?\s?S\.?\s?C\.?(?:\s?[AS]\.?)?\s*(?:§{1,2}|[Ss]ec(?:tion|s)?\.?)?\s*(\d+[a-zA-Z]*(?:[-–]\d+[a-zA-Z]*)*)((?:\([a-zA-Z0-9]{1,5}\))*)/g;

/**
 * The United States Code sections a text cites, in order: "42 U.S.C. § 1983", "15 USC 78j(b)",
 * "42 U.S.C.A. § 2000e-2(a)(1)". Of "§§ 1981, 1983" only the first is read. A hyphen is kept, because the Code's
 * own numbers have them ("2000e-2", "78u-4"): a range ("§§ 1331-1332") reads as one number, and the caller tries
 * the number before the hyphen when the Code has no such section. A parenthetical after a space ("§ 1983 (2018)")
 * is a year or a note, never a subsection.
 */
export function uscCitations(text: string): LawCitation[] {
  const out: LawCitation[] = [];
  for (const m of text.matchAll(USC)) {
    const title = String(Number(m[1]));
    if (title === "0" || Number(title) > 54) continue;
    out.push({
      corpus: "usc",
      title,
      section: m[2]!.replace(/–/g, "-").toLowerCase(),
      subsections: [...(m[3] ?? "").matchAll(/\(([a-zA-Z0-9]{1,5})\)/g)].map((s) => s[1]!),
    });
  }
  return out;
}

/** A citation as lawyers write it: "42 U.S.C. § 1983(b)(1)". */
export function lawCitationText(cite: Pick<LawCitation, "title" | "section"> & { subsections?: readonly string[] }): string {
  return `${cite.title} U.S.C. § ${cite.section}${(cite.subsections ?? []).map((s) => `(${s})`).join("")}`;
}

/** Where the publisher shows the section, for a reader to open. */
export function lawSectionUrl(cite: Pick<LawCitation, "title" | "section">): string {
  return `https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title${encodeURIComponent(cite.title)}-section${encodeURIComponent(cite.section)}&num=0&edition=prelim`;
}
