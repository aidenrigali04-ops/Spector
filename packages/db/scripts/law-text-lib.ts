/**
 * The United States Code as rows: reads one title's XML (USLM, as the Office of the Law Revision Counsel publishes
 * it at each release point) and gives each section's words as plain text. No XML library: a title is up to 115 MB
 * of regular markup, and a scan for the section tags reads it in a second or two.
 */

/** One section of a title, as stored. */
export interface LawSectionRow {
  /** The title's number as the Code writes it in an identifier: "42", or "28a" for an appendix. */
  title: string;
  /** "1983", "2000e-2", "1396a": lower case, a hyphen where the Code prints an en dash. */
  section: string;
  /** 0 for the only text of a section; 1, 2… when the Code prints more than one (a version not yet in effect). */
  n: number;
  heading: string;
  /** The law's words, one provision to a line. Notes, amendments and cross-references are left out. */
  body: string;
  /** The source credit: the acts the section comes from, "(R.S. § 1979; Pub. L. 96–170, …)". */
  credit: string;
  /** The Code's own status word when it has one: "repealed", "omitted", "transferred", "reserved"… */
  status: string;
  /** The chapter the section sits in, "CHAPTER 21—CIVIL RIGHTS"; "" when the title has none. */
  chapter: string;
  /** "THE PUBLIC HEALTH AND WELFARE". */
  titleName: string;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** Markup to one line of text. */
function inline(xml: string): string {
  return decode(xml.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .replace(/ ([,.;:)])/g, "$1")
    .trim();
}

/** Each of these starts a new line: the levels below a section, and the paragraphs and table rows inside them. */
const BLOCK = /<(?:subsection|paragraph|subparagraph|clause|subclause|item|subitem|subsubitem|continuation|level|p|tr|br)\b[^>]*>/g;

/** A section's words as plain text: one provision to a line, its number first. */
export function lawBodyText(xml: string): string {
  const lines = decode(
    xml
      .replace(/<(?:ref|footnote)\b[^>]*class="footnoteRef"[^>]*>[\s\S]*?<\/ref>/g, "")
      .replace(/<footnote\b[\s\S]*?<\/footnote>/g, "")
      .replace(BLOCK, "\n")
      // A provision's heading keeps its own line ("(a) Employer practices"), as the Code prints it.
      .replace(/<\/heading>/g, "\n")
      .replace(/<\/(?:td|th)>/g, " ")
      .replace(/<[^>]*>/g, ""),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l !== "");
  // A number alone on a line belongs with the words under it: "(a)" then "In general.—…".
  const out: string[] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (last !== undefined && /^(?:\([^()\s]{1,8}\))+$/.test(last)) out[out.length - 1] = `${last} ${line}`;
    else out.push(line);
  }
  return out.join("\n");
}

const TAG = /<(\/?)(section|chapter|title)\b([^>]*)>/g;
const IDENTIFIER = /\bidentifier="([^"]*)"/;
const OWN_SECTION = /^\/us\/usc\/t([0-9]+[a-z]?)\/s([^/\s]+)$/i;

function firstOf(xml: string, tag: string): string {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? inline(m[1]!) : "";
}

/**
 * The sections of one title's XML, in the Code's order. A section quoted inside a note (an act's own section,
 * printed under the section it amends) carries no Code identifier and is left inside its note.
 */
export function* uscSections(xml: string): Generator<LawSectionRow> {
  let titleName = "";
  let chapter = "";
  const seen = new Map<string, number>();
  TAG.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TAG.exec(xml)) !== null) {
    if (m[1] === "/") continue;
    const [, , tag, attrs] = m;
    const head = xml.slice(TAG.lastIndex, TAG.lastIndex + 2000);
    if (tag === "title") {
      if (!titleName) titleName = firstOf(head, "heading");
      continue;
    }
    if (tag === "chapter") {
      chapter = `${firstOf(head, "num")}${firstOf(head, "heading")}`.replace(/\s+/g, " ").trim();
      continue;
    }
    // Sections printed together ("§§ 3, 4. Repealed") carry each one's identifier, a space between.
    const ids = (IDENTIFIER.exec(attrs!)?.[1] ?? "").split(/\s+/).flatMap((one) => {
      const own = OWN_SECTION.exec(one);
      return own ? [own] : [];
    });
    if (ids.length === 0) continue;
    // The section ends at its own closing tag: sections quoted in its notes nest inside it.
    const from = TAG.lastIndex;
    let depth = 1;
    let end = xml.length;
    let next: RegExpExecArray | null;
    while ((next = TAG.exec(xml)) !== null) {
      if (next[2] !== "section") continue;
      depth += next[1] === "/" ? -1 : 1;
      if (depth === 0) {
        end = next.index;
        break;
      }
    }
    const inner = xml.slice(from, end);
    const headingEnd = inner.indexOf("</heading>");
    const afterHeading = headingEnd >= 0 ? headingEnd + "</heading>".length : 0;
    const stops = [inner.indexOf("<sourceCredit", afterHeading), inner.indexOf("<notes", afterHeading)].filter((i) => i >= 0);
    const bodyEnd = stops.length > 0 ? Math.min(...stops) : inner.length;
    const shared = {
      heading: headingEnd >= 0 ? firstOf(inner.slice(0, afterHeading), "heading") : "",
      body: lawBodyText(inner.slice(afterHeading, bodyEnd)),
      credit: firstOf(inner, "sourceCredit"),
      status: /\bstatus="([^"]+)"/.exec(attrs!)?.[1] ?? "",
      chapter,
      titleName,
    };
    for (const id of ids) {
      const title = id[1]!.toLowerCase();
      // The Code writes "2000e–2" with an en dash; a citation is typed with a hyphen.
      const section = decode(id[2]!).replace(/[–—]/g, "-").toLowerCase();
      const key = `${title}/${section}`;
      const n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      yield { title, section, n, ...shared };
    }
  }
}

/** The name a release point's file carries: "119-162not155" from "Public Law 119-162, except 119-155". */
export const RELEASE_NAME = /^\d{3}-\d{1,3}(?:not\d{1,3})*$/;

/** Where the Law Revision Counsel keeps a release point's file of every title. */
export function uscReleaseUrl(release: string): string {
  if (!RELEASE_NAME.test(release)) throw new Error('--release must be a release point\'s name, such as "119-162not155".');
  const [congress, rest] = [release.slice(0, 3), release.slice(4)];
  return `https://uscode.house.gov/download/releasepoints/us/pl/${congress}/${rest}/xml_uscAll@${release}.zip`;
}

/** A release in words: "Public Law 119-162, except Public Law 119-155". */
export function releaseInWords(release: string): string {
  if (!RELEASE_NAME.test(release)) return release;
  const congress = release.slice(0, 3);
  const [through, ...except] = release.slice(4).split("not");
  return `Public Law ${congress}-${through}${except.length > 0 ? `, except ${except.map((e) => `Public Law ${congress}-${e}`).join(" and ")}` : ""}`;
}

// ---------------------------------------------------------------------------------------------
// The Code of Federal Regulations (the eCFR's bulk XML, one file a title, from GovInfo)

const ECFR_BLOCK = /<(?:P|FP|HD[1-9]|TR|EXTRACT|NOTE|EXAMPLE|DIV|TCAP|BCAP)\b[^>]*>/g;
const ECFR_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec. 9, 2026" as "2026-12-09"; "" when it is no date. */
export function ecfrDate(text: string): string {
  const m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})/.exec(text);
  const month = m ? ECFR_MONTHS.indexOf(m[1]!.toLowerCase()) : -1;
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}` : "";
}

/** A regulation's words as plain text, a paragraph to a line; footnotes, authority and source notes left out. */
export function ecfrBodyText(xml: string): string {
  return decode(
    xml
      // The file wraps its lines anywhere, mid-sentence too: only a tag starts a new line.
      .replace(/\s+/g, " ")
      .replace(/<(FTNT|CITA|SECAUTH|EFFDNOT|EDNOTE|APPRO|XREF)\b[\s\S]*?<\/\1>/g, "")
      .replace(/<SU>[^<]*<\/SU>\s*<FTREF\s*\/>/g, "")
      .replace(ECFR_BLOCK, "\n")
      .replace(/<\/(?:TD|TH)>/g, " ")
      .replace(/<[^>]*>/g, ""),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l !== "")
    .join("\n");
}

/**
 * The sections of one title's eCFR file, in its order, and the latest date the file says it was amended through.
 * A run of reserved sections printed as one ("§§ 4.7-4.9 [Reserved]") is left out: it names no one section.
 */
export function ecfrSections(xml: string): { through: string; rows: LawSectionRow[] } {
  const through = [...xml.matchAll(/<AMDDATE>([^<]*)/g)].map((m) => ecfrDate(m[1]!)).sort().at(-1) ?? "";
  const titleName = inline(/<DIV1\b[^>]*>\s*<HEAD>([\s\S]*?)<\/HEAD>/.exec(xml)?.[1] ?? "").replace(/^Title \d+\s*[—-]+\s*/, "").replace(/\s*-+\s*Volume \d+$/i, "");
  const rows: LawSectionRow[] = [];
  const seen = new Map<string, number>();
  const tag = /<DIV([58])\b([^>]*)>\s*<HEAD>([\s\S]*?)<\/HEAD>/g;
  let part = "";
  let m: RegExpExecArray | null;
  while ((m = tag.exec(xml)) !== null) {
    if (m[1] === "5") {
      part = inline(m[3]!);
      continue;
    }
    const node = /\bNODE="(\d+):/.exec(m[2]!);
    const named = /\bN="§ ([^"\s]+)"/.exec(m[2]!);
    if (!node || !named) continue;
    const end = xml.indexOf("</DIV8>", tag.lastIndex);
    const inner = xml.slice(tag.lastIndex, end < 0 ? xml.length : end);
    const section = decode(named[1]!).toLowerCase();
    const heading = inline(m[3]!).replace(/^§+\s*\S+\s*/, "");
    const reserved = /^\[Reserved\]|\[Reserved\]\.?$/i.test(heading);
    const body = reserved ? "" : ecfrBodyText(inner);
    // A section left as a pointer to another ("xxx", with a cross-reference alone) has no words of its own.
    const status = reserved ? "reserved" : body === "" ? "transferred" : "";
    const key = `${node[1]}/${section}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    rows.push({
      title: node[1]!,
      section,
      n,
      heading,
      body,
      credit: inline(/<CITA\b[^>]*>([\s\S]*?)<\/CITA>/.exec(inner)?.[1] ?? ""),
      status,
      chapter: part,
      titleName,
    });
  }
  return { through, rows };
}

/** Where GovInfo keeps a title of the eCFR. */
export const ecfrTitleUrl = (title: number): string => `https://www.govinfo.gov/bulkdata/ECFR/title-${title}/ECFR-title${title}.xml`;

/** The rows of one body of law, from a JSON list: shared by each loader. With no body named, each row names its own. */
export const lawInsertSql = (corpus?: "usc" | "cfr"): string => `
insert into public.law_sections (corpus, title, section, n, heading, body, credit, status, chapter, title_name)
select ${corpus ? `'${corpus}'` : "t.corpus"}, t.title, t.section, t.n, t.heading, t.body, t.credit, t.status, t.chapter, t."titleName"
from jsonb_to_recordset($1::jsonb) as t(corpus text, title text, section text, n smallint, heading text, body text, credit text, status text, chapter text, "titleName" text)`;

// ---------------------------------------------------------------------------------------------
// The federal court rules, printed in the Code's appendix titles (11a, 18a, 28a)

/** The sets of rules, as the store names them. */
export const RULE_CORPORA = ["frcp", "frap", "fre", "frcrp", "frbp"] as const;
export type RuleCorpus = (typeof RULE_CORPORA)[number];

/** Which set a rule belongs to, from its identifier: the appendix to title 11 holds the bankruptcy rules alone. */
function ruleCorpus(identifier: string): RuleCorpus | null {
  const set = /\/courtRules\/([A-Za-z]+)\/rule/.exec(identifier)?.[1]?.toLowerCase();
  if (set === "civil") return "frcp";
  if (set === "app") return "frap";
  if (set === "evid") return "fre";
  if (set === "crim") return "frcrp";
  return null;
}

const RULE_TAG = /<(\/?)(courtRule)\b([^>]*)>/g;
const SET_NAMES: Readonly<Record<RuleCorpus, string>> = {
  frcp: "FEDERAL RULES OF CIVIL PROCEDURE",
  frap: "FEDERAL RULES OF APPELLATE PROCEDURE",
  fre: "FEDERAL RULES OF EVIDENCE",
  frcrp: "FEDERAL RULES OF CRIMINAL PROCEDURE",
  frbp: "FEDERAL RULES OF BANKRUPTCY PROCEDURE",
};

/**
 * The court rules in one appendix title's XML. `file` is the title's file name: in "usc11a.xml" every rule is a
 * bankruptcy rule, and elsewhere the rule's identifier names its set. Every rule is stored under the title "rules".
 */
export function* courtRules(xml: string, file: string): Generator<LawSectionRow & { corpus: RuleCorpus }> {
  const bankruptcy = /usc11a\.xml$/i.test(file);
  const seen = new Map<string, number>();
  RULE_TAG.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RULE_TAG.exec(xml)) !== null) {
    if (m[1] === "/") continue;
    const attrs = m[3]!;
    const identifier = IDENTIFIER.exec(attrs)?.[1] ?? "";
    const number = /\/rule([0-9]+(?:\.[0-9]+)?)$/.exec(identifier)?.[1];
    const corpus = bankruptcy ? "frbp" : ruleCorpus(identifier);
    if (!number || !corpus) continue;
    const from = RULE_TAG.lastIndex;
    let depth = 1;
    let end = xml.length;
    let next: RegExpExecArray | null;
    while ((next = RULE_TAG.exec(xml)) !== null) {
      depth += next[1] === "/" ? -1 : 1;
      if (depth === 0) {
        end = next.index;
        break;
      }
    }
    const inner = xml.slice(from, end);
    const headingEnd = inner.indexOf("</heading>");
    const afterHeading = headingEnd >= 0 ? headingEnd + "</heading>".length : 0;
    const stops = [inner.indexOf("<sourceCredit", afterHeading), inner.indexOf("<notes", afterHeading)].filter((i) => i >= 0);
    const bodyEnd = stops.length > 0 ? Math.min(...stops) : inner.length;
    // A set's supplemental rules start again at Rule 1 (the Social Security rules, after the civil rules): a
    // citation to "Fed. R. Civ. P. 1" is to the first, so a later rule of the same number is left out.
    const key = `${corpus}/${number}`;
    if (seen.has(key)) continue;
    seen.set(key, 1);
    const heading = headingEnd >= 0 ? firstOf(inner.slice(0, afterHeading), "heading") : "";
    const body = lawBodyText(inner.slice(afterHeading, bodyEnd));
    yield {
      corpus,
      title: "rules",
      section: number,
      n: 0,
      heading,
      body,
      credit: firstOf(inner, "sourceCredit"),
      // The heading says what became of an empty rule more exactly than the attribute does ("unknown" on an abrogated one).
      status: body !== "" ? (/\bstatus="([^"]+)"/.exec(attrs)?.[1] ?? "") : /Abrogated|Rescinded/i.test(heading) ? "abrogated" : /Transferred/i.test(heading) ? "transferred" : (/\bstatus="([^"]+)"/.exec(attrs)?.[1] ?? "reserved"),
      chapter: "",
      titleName: SET_NAMES[corpus],
    };
  }
}

// ---------------------------------------------------------------------------------------------
// California's codes, from the Legislature's weekly data file (downloads.leginfo.legislature.ca.gov, pubinfo_YYYY.zip):
// LAW_SECTION_TBL.dat names each section and the file that holds its words; LAW_TOC_TBL.dat names each heading.

/** One line of a .dat file as its fields: tab-separated, text in backticks, NULL for nothing. */
export function datFields(line: string): string[] {
  return line.split("\t").map((f) => (f === "NULL" ? "" : f.startsWith("`") && f.endsWith("`") && f.length >= 2 ? f.slice(1, -1) : f));
}

/** A California section's words as plain text, a paragraph to a line. */
export function camlBodyText(xml: string): string {
  const lines = decode(
    xml
      .replace(/\s+/g, " ")
      .replace(/<span class="[A-Za-z]*Space"\s*\/>/g, " ")
      .replace(/<(?:p|br|tr|table)\b[^>]*>/g, "\n")
      .replace(/<\/(?:td|th)>/g, " ")
      .replace(/<\/caml:Numerator>/g, "/")
      .replace(/<[^>]*>/g, ""),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l !== "");
  const out: string[] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (last !== undefined && /^(?:\([^()\s]{1,8}\))+$/.test(last)) out[out.length - 1] = `${last} ${line}`;
    else out.push(line);
  }
  return out.join("\n");
}

const tocKey = (code: string, path: readonly string[]): string => [code, ...path].join("|");

/** Each heading of the codes' contents, by its code and place: "CHAPTER 2. Pleadings Demanding Relief". */
export function caHeadings(tocLines: Iterable<string>): Map<string, CaHeading[]> {
  const out = new Map<string, CaHeading[]>();
  for (const line of tocLines) {
    const f = datFields(line);
    if (f.length < 8 || f[7] !== "Y") continue;
    // The heading ends with the range of sections under it, "[425.10. - 425.55.]", which is not part of its name.
    const range = /\[\s*\[?([0-9.]+)[a-z]*\.?\]?\s*-\s*\[?([0-9.]+)[a-z]*\.?\]?\s*\]\s*$/i.exec(f[6]!);
    const key = tocKey(f[0]!.toLowerCase(), f.slice(1, 6));
    const heading: CaHeading = { name: f[6]!.replace(/\s*\[[\][0-9a-z. -]*\]\s*$/i, "").trim(), from: range ? parseFloat(range[1]!) : null, to: range ? parseFloat(range[2]!) : null };
    const list = out.get(key);
    if (list) list.push(heading);
    else out.set(key, [heading]);
  }
  return out;
}

/** A heading and the sections it says are under it. A few places in a code carry two headings, told apart by their ranges. */
export interface CaHeading {
  name: string;
  from: number | null;
  to: number | null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * The day a text starts to apply, "YYYY-MM-DD", for putting a section's texts in order: the day its history says
 * it is operative when it names one, else the day it took effect. A text operative only on a condition goes last.
 */
export function caOperative(s: Pick<CaSectionListed, "effective" | "history">): string {
  if (/Conditionally operative/i.test(s.history)) return "9999-12-31";
  const m = /\bOperative\s+(?:on\s+)?([A-Z][a-z]+)\s+(\d{1,2}),\s+(\d{4})/.exec(s.history);
  const month = m ? MONTHS.indexOf(m[1]!.toLowerCase()) : -1;
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}` : s.effective.slice(0, 10);
}

/** A section as LAW_SECTION_TBL.dat lists it. */
export interface CaSectionListed {
  code: string;
  section: string;
  /** "YYYY-MM-DD hh:mm:ss": when this text took effect. */
  effective: string;
  /** Division, title, part, chapter, article: "" where the code has none. */
  path: string[];
  history: string;
  /** The file that holds the section's words. */
  lob: string;
}

/**
 * One line of LAW_SECTION_TBL.dat, when it is a numbered section in force of a code this names ("425.16", "437c").
 * The Constitution's sections ("SEC. 2.") and uncodified acts are left out.
 */
export function caSectionListed(line: string, codes: ReadonlySet<string>): CaSectionListed | null {
  const f = datFields(line);
  if (f.length < 16 || f[15] !== "Y") return null;
  const code = f[1]!.toLowerCase();
  // "425.16.", "437c.", "1203.1ab.", and a few in brackets: "[3300.]".
  const section = f[2]!.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!codes.has(code) || !/^\d+(?:\.\d+)*[a-z]{0,2}$/.test(section) || !f[14]) return null;
  return { code, section, effective: f[6]!, path: f.slice(8, 13), history: f[13]!.replace(/\s+/g, " ").trim(), lob: f[14]! };
}

/**
 * California's sections as rows. A section printed twice (one text in effect, one that applies later) keeps
 * both, the one that applies first first. `words` gives a section file's contents; `names` gives each code's name by its key.
 */
export function caRows(listed: readonly CaSectionListed[], headings: ReadonlyMap<string, readonly CaHeading[]>, names: ReadonlyMap<string, string>, words: (lob: string) => string): (LawSectionRow & { corpus: "ca" })[] {
  const seen = new Map<string, number>();
  const ordered = [...listed].sort((a, b) => (a.code === b.code ? (a.section === b.section ? a.effective.localeCompare(b.effective) : 0) : a.code.localeCompare(b.code)));
  // A stable sort keeps the file's order within a code; only the texts of one section are put in date order.
  const bySection = new Map<string, CaSectionListed[]>();
  for (const s of ordered) {
    const key = `${s.code}|${s.section}`;
    const list = bySection.get(key);
    if (list) list.push(s);
    else bySection.set(key, [s]);
  }
  const out: (LawSectionRow & { corpus: "ca" })[] = [];
  for (const list of bySection.values()) {
    list.sort((a, b) => caOperative(a).localeCompare(caOperative(b)));
    for (const s of list) {
      const key = `${s.code}|${s.section}`;
      const n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      // The lowest heading the section sits under: its article, else its chapter, and so on up.
      let chapter = "";
      for (let depth = 5; depth >= 1 && chapter === ""; depth--) {
        if (s.path[depth - 1] === "") continue;
        const under = headings.get(tocKey(s.code, [...s.path.slice(0, depth), ...Array<string>(5 - depth).fill("")])) ?? [];
        const number = parseFloat(s.section);
        chapter = (under.find((h) => h.from !== null && h.to !== null && number >= h.from && number <= h.to) ?? under[0])?.name ?? "";
      }
      out.push({ corpus: "ca", title: s.code, section: s.section, n, heading: "", body: camlBodyText(words(s.lob)).replaceAll("\u0000", ""), credit: s.history, status: "", chapter, titleName: names.get(s.code) ?? "" });
    }
  }
  return out;
}

export const CA_DATA_URL = (year: number): string => `https://downloads.leginfo.legislature.ca.gov/pubinfo_${year}.zip`;

// ---------------------------------------------------------------------------------------------
// Texas's codes, from the Legislature's per-code files (tcss.legis.texas.gov/resources/Zips/PE.htm.zip): one
// HTML file to a chapter, each section opened by an anchor of its number and a bold "Sec. 19.02.  MURDER." link.

/** The codes loaded, by the Legislature's key, and the files' index. The Constitution, uncodified laws and Vernon's Civil Statutes are left out. */
export const TX_CODE_KEYS = ["ag", "al", "bc", "bo", "cp", "cr", "ed", "el", "es", "fa", "fi", "gv", "hs", "hr", "in", "la", "lg", "nr", "oc", "pw", "pe", "pr", "sd", "tx", "tn", "ut", "wa"] as const;
export const TX_INDEX_URL = "https://statutes.capitol.texas.gov/assets/StatuteCodeDownloads.json";
export const txCodeUrl = (key: string): string => `https://tcss.legis.texas.gov/resources/Zips/${key.toUpperCase()}.htm.zip`;

/** A chapter's own file in a code's zip: "pe.19.htm", "CR.42A.htm". */
export const TX_CHAPTER_FILE = /^[a-z0-9]{2}\.[0-9a-z]+\.htm$/i;
const TX_ANCHOR = /<a name="[^"]+"><\/a><a name="[\d.]+"><\/a>/g;
// The section's own bold link. Centred notes may stand before it: "Text of article effective until April 01, 2027".
const TX_HEAD = /<a target="_blank"[^>]*font-weight:bold[^>]*>\s*(?:Sec|Art)\.\s+([0-9][0-9A-Za-z.]*?)\.(?:\s+([^<]*))?<\/a>/;
const txText = (html: string): string => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").replace(/ ([,.;:)])/g, "$1").trim();
const TX_CREDIT = /^(?:Acts? \d{4}|Added (?:as|by)\b|Amended by|(?:Subsecs?|Secs?|Arts?)\.? [^.]{0,40}\b(?:amended|added|repealed) by|Transferred|Redesignated|Renumbered|Reenacted|Repealed by)/;
const TX_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NOTE = "\u0001";

/** The latest day a note names, "YYYY-MM-DD": "effective on April 01, 2027", "eff. Sept. 1, 2027". "" when it names none. */
function txNoteDay(note: string): string {
  let latest = "";
  for (const m of note.matchAll(/\b([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2}),\s+(\d{4})/g)) {
    const month = TX_MONTHS.indexOf(m[1]!.toLowerCase());
    if (month < 0) continue;
    const day = `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
    if (day > latest) latest = day;
  }
  return latest;
}

/**
 * What a note before a section says of it, as a status: "" for a note that only names the act a text comes from
 * or says the text applies until a day. `today` is "YYYY-MM-DD": a repeal or a text with a later day has not happened yet.
 */
export function txNoteStatus(note: string, today: string): string {
  if (/declared unconstitutional/i.test(note)) return "unconstitutional";
  if (/Pending publication of the current statutes/i.test(note)) return "amended";
  const later = txNoteDay(note) > today;
  if (/^Text of (?:section|article|chapter|subchapter) effective on\b/i.test(note)) return later ? "not_yet" : "";
  if (/^Text of (?:section|article|chapter|subchapter) effective until\b/i.test(note)) return later ? "" : "noted";
  // "…, this section was repealed by…": the whole section. "The proviso in this article was repealed" is a part.
  if (/(?:^|,\s)this (?:section|article) was repealed\b/i.test(note) && !later) return "repealed";
  if (/^(?:Text of (?:section|article) as |For text of |For expiration of )/i.test(note)) return "";
  return "noted";
}

const TX_RANK = ["", "noted", "amended", "not_yet", "repealed", "unconstitutional"];

/**
 * One chapter file's sections as rows. A section printed more than once (two texts of an amendment, or separate
 * sections given one number) keeps each in the file's order. The lines of acts under a section are its credit,
 * not its words. A publisher's note before a section goes first in the credit, before " || "; a note inside a
 * section ("Text of subsection effective until…") stays in its words, in square brackets.
 */
export function txSections(html: string, code: string, codeName: string, today: string): (LawSectionRow & { corpus: "tx" })[] {
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
  // "PENAL CODE  CHAPTER 19. CRIMINAL HOMICIDE": the chapter is what follows the code's name.
  const chapter = decode(title).replace(/\s+/g, " ").trim().replace(new RegExp(`^${codeName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`, "i"), "");
  const out: (LawSectionRow & { corpus: "tx" })[] = [];
  const seen = new Map<string, number>();
  const starts = [...html.matchAll(TX_ANCHOR)].map((m) => m.index + m[0].length);
  for (let i = 0; i < starts.length; i++) {
    const chunk = html.slice(starts[i]!, i + 1 < starts.length ? starts[i + 1]! : html.length);
    const head = TX_HEAD.exec(chunk);
    if (!head) continue;
    const section = head[1]!.toLowerCase();
    // What the publisher says of this text before it: when it applies, that it was repealed or held unconstitutional.
    const notes = [...chunk.slice(0, head.index).matchAll(/<p class="center"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => txText(m[1]!)).filter((t) => t !== "");
    const lines = decode(
      chunk
        .slice(head.index + head[0].length)
        // A centred line is a note on what follows, or the next subchapter's heading: marked, and told apart below.
        .replace(/<p class="center"[^>]*>([\s\S]*?)<\/p>/g, (_, inner: string) => `\n${NOTE}${inner.replace(/<[^>]*>/g, " ")}\n`)
        .replace(/<(?:p|br|tr|table)\b[^>]*>/g, "\n")
        .replace(/<\/(?:td|th)>/g, " ")
        .replace(/<[^>]*>/g, ""),
    )
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter((l) => l !== "" && l !== NOTE);
    const body: string[] = [];
    const credit: string[] = [];
    let inner = false;
    for (const line of lines) {
      if (line.startsWith(NOTE)) {
        const note = line.slice(1).trim().replace(/ ([,.;:)])/g, "$1");
        // A heading is in capitals ("SUBCHAPTER B. ..."); a note is a sentence.
        if (/[a-z]{3}/.test(note)) {
          body.push(`[${note}]`);
          inner = true;
        }
      } else if (TX_CREDIT.test(line)) credit.push(line);
      else body.push(line);
    }
    // A note after the section's last words is about what comes next, not this section.
    while (body.length > 0 && /^\[.*\]$/.test(body.at(-1)!)) body.pop();
    if (!body.some((l) => /^\[.*\]$/.test(l))) inner = false;
    const words = body.filter((l) => !/^\[.*\]$/.test(l));
    const n = seen.get(section) ?? 0;
    seen.set(section, n + 1);
    const heading = decode(head[2] ?? "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
    const acts = credit.join(" ");
    const noted = notes.map((t) => txNoteStatus(t, today)).sort((x, y) => TX_RANK.indexOf(y) - TX_RANK.indexOf(x))[0] ?? "";
    out.push({
      corpus: "tx",
      title: code,
      section,
      n,
      heading,
      body: (words.length === 0 ? "" : body.join("\n")).replaceAll("\u0000", ""),
      credit: notes.length > 0 ? `${notes.join(" ")} || ${acts}` : acts,
      status: noted !== "" ? noted : words.length === 0 ? (/Repealed/i.test(acts) ? "repealed" : /Transferred|Redesignated|Renumbered/i.test(acts) ? "transferred" : "reserved") : inner ? "noted" : "",
      chapter,
      titleName: codeName,
    });
  }
  return out;
}

/** One part of a New York law as the Senate's Open Legislation service gives it: a chapter, article or section. */
export interface NyNode {
  locationId: string;
  docType: string;
  docLevelId?: string | null;
  title?: string | null;
  text?: string | null;
  repealed?: boolean | null;
  documents?: { items?: NyNode[] | null } | null;
}

export const NY_API = "https://legislation.nysenate.gov/api/3/laws";
/** The kinds of law read: the consolidated laws and the court acts. Unconsolidated session laws are not. */
export const NY_LAW_TYPES: readonly string[] = ["CONSOLIDATED", "COURT_ACTS"];
/** A law's name as it is said: "Penal" is the Penal Law; "Family Court Act" is whole as it is. */
export const nyLawName = (name: string): string => {
  const said = name.replace(/&/g, "and").replace(/\s+/g, " ").trim();
  return /(?:Law|Act|Rules|Code|Governments)$/.test(said) ? said : `${said} Law`;
};

const NY_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
function nyDay(words: string): string | null {
  const m = /\b([A-Z][a-z]+)\.?\s+(\d{1,2}),\s*(\d{4})\b/.exec(words);
  const month = m ? NY_MONTHS.findIndex((name) => name.startsWith(m[1]!.toLowerCase().slice(0, 3))) : -1;
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}` : null;
}
/** What a note on a whole section says of it: "Effective July 18, 2027", "Repealed January 1, 2030", "There are 2 § 260.31's". */
export function nyNoteStatus(note: string, today: string): string {
  const day = nyDay(note);
  if (/^Effective until/i.test(note)) return day && day < today ? "expired" : "noted";
  if (/^Effective\b/i.test(note)) return day ? (day > today ? "not_yet" : "") : "noted";
  if (/^Repealed/i.test(note)) return day && day <= today ? "repealed" : "noted";
  if (/^Expire[sd]/i.test(note)) return day && day <= today ? "expired" : "noted";
  return "noted";
}
// The text in force goes first: then one with a note, one not yet in effect, and one that has ended.
const NY_RANK = ["", "noted", "not_yet", "expired", "repealed", "reserved"];
const NY_OPEN = /^(\*+\s*)?(?:(?:§+|Rule\.?|Section\.?|Sec\.)\s*)?(\d[0-9A-Za-z.-]*?)\.?(\*+)?(?:\s+|$)/i;
const NY_LEVEL_NAME: Readonly<Record<string, string>> = { ARTICLE: "Article", TITLE: "Title", PART: "Part", SUBPART: "Subpart", SUBARTICLE: "Subarticle", SUBTITLE: "Subtitle" };

/**
 * The sections of one New York law, from the Senate's tree of it. The text is printed in lines of a set width: a
 * line that opens with a space begins a paragraph, and the others run on. A section opens with its number and its
 * heading, which are kept apart from its words. An asterisk or two marks text with a note ("* NB Effective until July 18,
 * 2027"): where it marks the section's opening the note is on the whole section and goes first in the credit,
 * before " || "; where it marks a subdivision the note stays in the words, in square brackets. A section printed
 * twice (one text in force, one to come) becomes two, the text in force first.
 */
export function nySections(root: NyNode, law: string, lawName: string, today: string): (LawSectionRow & { corpus: "ny" })[] {
  const out: (LawSectionRow & { corpus: "ny" })[] = [];
  const walk = (node: NyNode, under: string) => {
    if (node.docType === "SECTION") {
      const section = node.locationId.replace(/\*\d*$/, "").toLowerCase();
      const paras: string[] = [];
      for (const raw of (node.text ?? "").replace(/\\n/g, "\n").replaceAll("\u0000", "").split("\n")) {
        const line = raw.replace(/[^\S\n]+/g, " ").trimEnd();
        if (line.trim() === "") continue;
        const last = paras.at(-1);
        if (last === undefined || line.startsWith(" ") || /^\*+\s/.test(line)) paras.push(line.trim());
        else paras[paras.length - 1] = `${last}${/[A-Za-z]-$/.test(last) ? "" : " "}${line.trim()}`;
      }
      const title = (node.title ?? "").replace(/\s+/g, " ").trim();
      const number = NY_OPEN.exec(paras[0] ?? "")?.[2]?.toLowerCase();
      // Where each text of the section begins: the first paragraph, and a later one marked and numbered as it is.
      const starts = paras.flatMap((para, i) => (i === 0 || (number !== undefined && /^\*+\s*(?:§|Rule|Section)/i.test(para) && NY_OPEN.exec(para)?.[2]?.toLowerCase() === number) ? [i] : []));
      const texts = starts.length > 0 ? starts.map((at, k) => paras.slice(at, starts[k + 1] ?? paras.length)) : [[]];
      for (const text of texts) {
        const open = NY_OPEN.exec(text[0] ?? "");
        const marked = open?.[1] !== undefined || open?.[3] !== undefined;
        let rest = (text[0] ?? "").slice(open?.[0].length ?? 0);
        let heading = title.replace(/\.{3}$/, "").trim();
        const cut = /\.{3}$/.test(title);
        if (heading !== "" && rest.toLowerCase().startsWith(heading.toLowerCase())) {
          rest = rest.slice(heading.length);
          if (cut) {
            // The tree's heading was cut short: the text has the rest of it, to its full stop.
            const stop = rest.search(/\.(?:\s|$)/);
            if (stop >= 0 && stop < 300) {
              heading += rest.slice(0, stop);
              rest = rest.slice(stop);
            } else if (text.length > 1 && rest.length < 300) {
              // A heading printed on lines of its own, without a full stop: the paragraph is the heading.
              heading += rest;
              rest = "";
            } else {
              // No telling where the heading ends: the words begin at the word the tree's heading was cut in.
              const word = heading.lastIndexOf(" ");
              rest = `${heading.slice(word + 1)}${rest}`;
              heading = heading.slice(0, Math.max(word, 0));
            }
          }
          rest = rest.replace(/^\.?\s*(?:--\s*)?/, "");
        } else if (open) {
          const stop = rest.search(/\.(?:\s|$)/);
          if (stop >= 0 && stop < 300) {
            if (heading === "" || cut) heading = rest.slice(0, stop).trim();
            rest = rest.slice(stop + 1).replace(/^\s*(?:--\s*)?/, "");
          }
        }
        // A section that is one sentence has no heading: the sentence is its words.
        if (rest.trim() === "" && text.slice(1).every((para) => /^\*+\s*NB\s/.test(para)) && heading !== "" && !/^\(?(?:reserved|repealed|expired|renumbered|omitted)\b/i.test(heading)) {
          rest = `${heading}.`;
          if (cut || heading !== title) heading = "";
        }
        // A mark straight after the heading is on the first subdivision.
        let within = /^\*+\s/.test(rest.trim());
        const body: string[] = rest.trim() === "" ? [] : [rest.trim().replace(/^\*+\s*/, "")];
        const notes: string[] = [];
        let inner = false;
        for (const para of text.slice(1)) {
          const note = /^\*+\s*NB\s+(.*)$/.exec(para)?.[1]?.trim();
          if (note !== undefined) {
            // A note after a marked subdivision is on that subdivision; any other is on the section.
            if (within || !marked) {
              body.push(`[${note}]`);
              inner = true;
            } else notes.push(note);
            within = false;
          } else if (/^\*+\s/.test(para)) {
            body.push(para.replace(/^\*+\s*/, ""));
            within = true;
          } else body.push(para);
        }
        const words = body.filter((l) => !/^\[.*\]$/.test(l));
        const noted = notes.map((t) => nyNoteStatus(t, today)).sort((x, y) => NY_RANK.indexOf(y) - NY_RANK.indexOf(x))[0];
        out.push({
          corpus: "ny",
          title: law,
          section,
          n: 0,
          heading: heading.replace(/\.$/, ""),
          body: words.length === 0 ? "" : body.join("\n"),
          credit: notes.length > 0 ? `${notes.join(" ")} || ` : "",
          status: node.repealed ? "repealed" : words.length === 0 ? "reserved" : noted !== undefined && noted !== "" ? noted : inner ? "noted" : "",
          chapter: under,
          titleName: lawName,
        });
      }
      return;
    }
    const kind = NY_LEVEL_NAME[node.docType];
    const here = kind ? `${kind} ${node.docLevelId ?? ""}`.trim() + (node.title ? `. ${node.title.replace(/\s+/g, " ").trim()}` : "") : under;
    for (const child of node.documents?.items ?? []) walk(child, here);
  };
  walk(root, "");
  // A number printed more than once (two texts, or two sections given one number): the text in force is first.
  const byNumber = new Map<string, (LawSectionRow & { corpus: "ny" })[]>();
  for (const row of out) byNumber.set(row.section, [...(byNumber.get(row.section) ?? []), row]);
  for (const rows of byNumber.values()) [...rows].sort((a, b) => NY_RANK.indexOf(a.status) - NY_RANK.indexOf(b.status)).forEach((row, n) => (row.n = n));
  return out;
}

// ── Florida: the Florida Statutes, from the Legislature's own pages (Online Sunshine) ──────────────────────────

export const FL_BASE = "https://www.leg.state.fl.us/statutes/";
export const FL_TOC_URL = `${FL_BASE}index.cfm?Mode=View%20Statutes&Submenu=1&Tab=statutes`;
export const flTitleUrl = (title: string): string => `${FL_BASE}index.cfm?App_mode=Display_Index&Title_Request=${title}`;
export const flChapterUrl = (range: string, chapter: string): string => `${FL_BASE}index.cfm?App_mode=Display_Statute&URL=${range}/${chapter}/${chapter}.html`;
/** The titles the table of contents lists, as it numbers them: "I", "XLV". */
export const flTitles = (toc: string): string[] => [...new Set([...toc.matchAll(/Title_Request=([IVXLC]+)\b/g)].map((m) => m[1]!))];
/** The chapters a title's page lists, each with the folder its pages are in: ["0768", "0700-0799"]. */
export const flChapters = (titlePage: string): [chapter: string, range: string][] =>
  [...new Map([...titlePage.matchAll(/URL=(\d{4}-\d{4})\/(\d{4})\/\2ContentsIndex\.html/g)].map((m) => [m[2]!, m[1]!] as const))];
/** The year of the edition a page shows: "The 2026 Florida Statutes". */
export const flEdition = (page: string): string => /The (\d{4}) Florida Statutes/.exec(page)?.[1] ?? "";

const FL_VOID = new Set(["br", "img", "col", "hr", "meta", "link", "input"]);
const FL_INDEX = /\b(?:IndexItem|CatchlineIndex|PartIndex|SubPartIndex)\b/;
const FL_ZONES = ["SectionNumber", "CatchlineText", "SectionBody", "HistoryText", "Note"] as const;
const FL_TOKEN = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)/g;
const flTidy = (text: string): string => text.replace(/[\s\u00a0\u2003]+/g, " ").replace(/ ([,.;:)])/g, "$1").trim();

/** What a numbered note says of a section: one repealed or expired on a day now past is gone; the others carry the note. */
export function flNoteStatus(note: string, today: string): string {
  const ended = /^(Repealed|Expired)(?: effective)? ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(note);
  const day = ended ? nyDay(ended[2]!) : null;
  return day && day <= today ? (ended![1] === "Expired" ? "expired" : "repealed") : "noted";
}

/**
 * The sections of one chapter of the Florida Statutes, from the Legislature's page of it. Each level ("(1)",
 * "(a)", "1.", "a.") begins a line, as does each paragraph the page sets apart. The lists of sections that open a
 * chapter and a part are passed over. A small raised number marks text with a note at the section's foot: the
 * marks are left out of the words, the numbered notes go first in the credit, before " || ", and the section's
 * status says it carries one. The history ("s. 1, ch. 73-313…") and a note without a number ("Former s. 54.28.")
 * follow it.
 */
export function flSections(html: string, today: string): (LawSectionRow & { corpus: "fl" })[] {
  const rows: (LawSectionRow & { corpus: "fl" })[] = [];
  const start = html.indexOf('<div class="Chapters"');
  if (start < 0) return rows;
  const stack: { tag: string; cls: string }[] = [];
  let skipAt = -1;
  let chapterNumber = "";
  let chapterName = "";
  let partNumber = "";
  let partName = "";
  let partAt = -1;
  const seen = new Map<string, number>();
  let cur: { at: number; marked: boolean; number: string; heading: string; lines: string[]; history: string; notes: { mark: string; text: string }[] } | null = null;
  const line = (): void => {
    if (cur && cur.lines[cur.lines.length - 1] !== "") cur.lines.push("");
  };
  const add = (text: string): void => {
    if (cur) cur.lines[cur.lines.length - 1] += text;
  };
  FL_TOKEN.lastIndex = start;
  for (let m = FL_TOKEN.exec(html); m; m = FL_TOKEN.exec(html)) {
    if (m[4] !== undefined) {
      if (skipAt >= 0 || stack.length === 0) continue;
      const text = decode(m[4]);
      const top = stack[stack.length - 1]!;
      if (!cur) {
        if (top.cls === "ChapterNumber") chapterNumber += text;
        else if (top.cls === "ChapterName") chapterName += ` ${text}`;
        else if (top.cls === "PartNumber" && partAt >= 0) partNumber += text;
        else if (top.tag === "span" && top.cls.includes("PartTitle") && partAt >= 0) partName += ` ${text}`;
        continue;
      }
      const raised = stack.some((s) => s.tag === "sup");
      let zone: (typeof FL_ZONES)[number] | "" = "";
      for (let i = stack.length - 1; i >= cur.at && zone === ""; i--) zone = FL_ZONES.find((z) => stack[i]!.cls.split(" ").includes(z)) ?? "";
      if (zone === "Note") {
        const note = cur.notes[cur.notes.length - 1]!;
        if (raised) note.mark += text.trim();
        else if (top.cls !== "NoteTitle") note.text += text;
      } else if (raised) {
        if (zone === "") cur.marked = true;
      } else if (zone === "SectionNumber") cur.number += text;
      else if (zone === "CatchlineText") cur.heading += text;
      else if (zone === "HistoryText") cur.history += text;
      else if (zone === "SectionBody") {
        if (top.cls.includes("HorizontalRule")) add("____");
        else if (top.cls === "Denominator") add(`/${text}`);
        else if (top.cls === "Number") {
          // Levels that open together are printed as one label, "(a)1." or "1.a.", at times with a note's mark
          // between them: each takes a line of its own.
          for (const label of flTidy(text).match(/\([^)]+\)|[^().\s]+\.?/g) ?? []) {
            line();
            add(`${label} `);
          }
        } else add(text);
      }
      continue;
    }
    const tag = m[2]!.toLowerCase();
    if (m[1] === "/") {
      if (FL_VOID.has(tag)) continue;
      // A closing tag ends the nearest element of its name: a stray one is passed over.
      let at = stack.length - 1;
      while (at >= 0 && stack[at]!.tag !== tag) at--;
      if (at < 0) continue;
      stack.length = at;
      if (skipAt >= 0 && stack.length < skipAt) skipAt = -1;
      if (partAt >= 0 && stack.length < partAt) {
        partAt = -1;
        partNumber = "";
        partName = "";
      }
      if (cur && stack.length < cur.at) {
        const section = flTidy(cur.number).toLowerCase();
        if (section !== "") {
          const numbered = cur.notes.filter((n) => n.mark !== "").map((n) => flTidy(n.text.replace(/^\s*\u2014/, "")));
          const plain = cur.notes.filter((n) => n.mark === "").map((n) => `Note.\u2014${flTidy(n.text.replace(/^\s*\u2014/, ""))}`);
          const history = [flTidy(cur.history), ...plain].filter((part) => part !== "").join(" ");
          const n = seen.get(section) ?? 0;
          seen.set(section, n + 1);
          const chapter = `${flTidy(chapterNumber)}. ${flTidy(chapterName)}${partNumber ? `; ${flTidy(partNumber)}. ${flTidy(partName)}` : ""}`;
          rows.push({
            corpus: "fl",
            title: "fs",
            section,
            n,
            heading: flTidy(cur.heading).replace(/\.$/, ""),
            body: cur.lines.map(flTidy).filter((l) => l !== "").join("\n"),
            credit: numbered.length > 0 ? `${numbered.join(" ")} || ${history}` : history,
            status: numbered.length === 0 ? "" : cur.marked ? flNoteStatus(numbered[0]!, today) : "noted",
            chapter,
            titleName: "Florida Statutes",
          });
        }
        cur = null;
      }
      if (stack.length === 0) break;
      continue;
    }
    const cls = /\bclass="([^"]*)"/.exec(m[3]!)?.[1] ?? "";
    const closed = FL_VOID.has(tag) || /\/\s*$/.test(m[3]!);
    if (skipAt < 0 && cur) {
      const inBody = stack.some((s, i) => i >= cur!.at && s.cls === "SectionBody");
      const inNote = stack.some((s, i) => i >= cur!.at && s.cls === "Note");
      // A break inside a table's cell is a space: the row stays one line, so no cell's words open a line of their own.
      const inCell = tag === "br" && stack.some((s, i) => i >= cur!.at && s.tag === "td");
      if (inBody && inCell) add(" ");
      else if (inBody && (tag === "div" || tag === "p" || tag === "tr" || tag === "br" || tag === "table" || (tag === "span" && cls === "Number"))) line();
      else if (inBody && tag === "td") add(" ");
      else if (inNote && (tag === "div" || tag === "p" || tag === "tr" || tag === "br" || tag === "td")) cur.notes[cur.notes.length - 1]!.text += " ";
      if (tag === "div" && cls === "Note") cur.notes.push({ mark: "", text: "" });
    }
    if (closed) continue;
    stack.push({ tag, cls });
    if (skipAt >= 0) continue;
    if (FL_INDEX.test(cls)) skipAt = stack.length;
    else if (tag === "div" && cls === "Part") partAt = stack.length;
    else if (tag === "div" && cls === "Section" && !cur) cur = { at: stack.length, marked: false, number: "", heading: "", lines: [""], history: "", notes: [] };
  }
  return rows;
}
