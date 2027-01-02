import "server-only";
import { lawCitationText, lawSectionUrl, uscCitations, type LawCitation, type LawSection, type SourceDeps } from "@spector/sources";
import type { FoundStatute } from "./contracts";
import { passagesOf, soon, type ResearchNotes } from "./research";

/**
 * The sections of the United States Code a legal question turns on, read from our own copy of the Code before the
 * answer is written. The member's own citations come first, then those the search-writing call named; code reads each
 * one, so a section that does not exist is never shown. Federal statutes only: no state's code is held.
 */

/** The most sections an answer is shown. */
export const STATUTES_MAX = 3;
/** A section no longer than this is shown whole; of a longer one, its opening and the stretches nearest the question. */
const WHOLE_CHARS = 2_400;
const OPENING_CHARS = 700;
const STRETCH = { count: 2, chars: 800 };
/** The words shown from the subsection a citation names. */
const SUBSECTION_CHARS = 1_200;
const READ_MS = 3_000;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** A stretch of the body, one line, cut at a whole word and marked only where words follow it. */
const stretch = (body: string, at: number, chars: number) => (at + chars >= body.length ? oneLine(body.slice(at)) : oneLine(body.slice(at, at + chars)).replace(/\s\S*$/, " …"));

/** Where the cited subsection's own line begins, each level after the one before; -1 when the section has no such level. */
function subsectionAt(body: string, levels: readonly string[]): number {
  let at = -1;
  for (const l of levels) {
    at = body.indexOf(`(${l})`, at + 1);
    if (at === -1) return -1;
  }
  return at;
}

/** What of a section the answer is shown: `cited`, the levels of each citation to it. */
export function sectionToShow(body: string, citedLevels: readonly (readonly string[])[], terms: string[]): string {
  const whole = oneLine(body);
  if (whole.length <= WHOLE_CHARS) return whole;
  const starts = [...new Set(citedLevels.filter((l) => l.length > 0).map((l) => subsectionAt(body, l)))].filter((at) => at !== -1).sort((a, b) => a - b);
  const cited = starts.map((at) => stretch(body, at, SUBSECTION_CHARS));
  const near = cited.length > 0 ? [] : passagesOf(whole.slice(OPENING_CHARS), terms, STRETCH);
  return [stretch(whole, 0, OPENING_CHARS), ...cited, ...near].join("\n");
}

/** The sections named, read from the Code; empty when none is named, none exists or the Code can't be read. Never throws. */
export async function findStatutes(question: string, notes: ResearchNotes, sources: SourceDeps, signal?: AbortSignal): Promise<FoundStatute[]> {
  const law = sources.lawText;
  if (!law) return [];
  const cites = new Map<string, LawCitation & { levels: string[][] }>();
  for (const c of [question, ...notes.statutes].flatMap(uscCitations)) {
    const id = `${c.title}:${c.section}`;
    const had = cites.get(id);
    if (had) had.levels.push(c.subsections);
    else cites.set(id, { ...c, levels: [c.subsections] });
  }
  const terms = [notes.issue, notes.usual, question].filter(Boolean);
  const read = await Promise.all(
    [...cites.values()].slice(0, STATUTES_MAX).map(async (c): Promise<FoundStatute | null> => {
      const got = await soon(law.section(c).catch(() => null), signal, READ_MS);
      // The text in force: the first the Code prints that has words; a later one is not yet in effect.
      const s: LawSection | undefined = got?.sections.find((x) => x.body !== "") ?? got?.sections[0];
      if (!got || !s) return null;
      return {
        citation: lawCitationText({ title: c.title, section: c.section }),
        heading: s.heading,
        text: s.body === "" ? "" : sectionToShow(s.body, c.levels, terms),
        through: got.release.through,
        url: lawSectionUrl(c),
        ...(s.status || s.body === "" ? { gone: s.status || "no text" } : {}),
      };
    }),
  );
  return read.filter((s): s is FoundStatute => s !== null);
}
