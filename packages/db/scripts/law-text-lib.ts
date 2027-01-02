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
