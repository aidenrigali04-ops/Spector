import "server-only";
import { isRuleSet, lawCitations, lawCitationText, lawSectionUrl, RULE_SETS, stateCode, type LawCitation, type LawSection, type SourceDeps } from "@spector/sources";
import { type Numbered, subsectionStart } from "../citecheck/checks/statute";
import type { FoundStatute } from "./contracts";
import { passagesOf, soon, type ResearchNotes } from "./research";

/**
 * The statutes, regulations and court rules a legal question turns on, read from our own copy of each before the
 * answer is written: the United States Code, the Code of Federal Regulations, the federal court rules, and the
 * codes of California and Texas, the laws of New York and the Florida Statutes. The member's own citations come first, then those the search-writing call named;
 * code reads each one, so a section that does not exist is never shown. Another state's code is not held.
 */

/** The body of law a citation is to, as the answer is told it. Texas says its online text is not the official version; New York's Senate, that its service is not an official source. */
export function lawSourceName(cite: Pick<LawCitation, "corpus" | "title">): string {
  if (isRuleSet(cite.corpus)) return RULE_SETS[cite.corpus].name;
  const code = stateCode(cite.corpus, cite.title)?.name;
  if (code) return cite.corpus === "tx" ? `${code} as the Legislature publishes it online (not the official version)` : cite.corpus === "ny" ? `${code} as the State Senate publishes it online (not an official source)` : cite.corpus === "fl" ? `${code} as the Legislature publishes them online` : code;
  return cite.corpus === "cfr" ? "the Code of Federal Regulations" : "the United States Code";
}

/** A publisher's status that leaves a section in force, and what the answer is told of it. */
const CAUTIONS: Readonly<Record<string, string>> = {
  amended: "its publisher notes an amendment whose text it has not yet printed",
  noted: "its publisher prints a note with it that may limit it",
};

/** The most sections an answer is shown. */
export const STATUTES_MAX = 3;
/** A section no longer than this is shown whole; of a longer one, its opening and the stretches nearest the question. */
const WHOLE_CHARS = 2_400;
const OPENING_CHARS = 700;
const STRETCH = { count: 2, chars: 800 };
/** The words shown from the subsection a citation names. */
const SUBSECTION_CHARS = 1_200;
/** The words shown of each level above it. */
const LEAD_CHARS = 500;
const READ_MS = 3_000;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** A stretch of the body, one line, cut at a whole word and marked only where words follow it. */
const stretch = (body: string, at: number, chars: number) => (at + chars >= body.length ? oneLine(body.slice(at)) : oneLine(body.slice(at, at + chars)).replace(/\s\S*$/, " …"));

/** One provision of a section: the levels it stands under, its own last, and where its label and its words begin. */
interface Provision { path: string[]; at: number }
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"];
const nextRoman = (was: string | undefined) => ROMAN[was ? ROMAN.indexOf(was.toLowerCase()) + 1 : 0];

/**
 * The provisions of a section in order, by the Code's own scheme: (a), (1), (A), (i), (I), (aa). The Code is held a
 * provision to a line, so a label counts only where it opens a line: "(c)" inside another's words is a cross-reference.
 */
function provisions(body: string): Provision[] {
  const labels = [...body.matchAll(/^[^\S\n]*(?:\([a-zA-Z0-9]{1,5}\)[^\S\n]*)+/gm)].flatMap((m) => [...m[0].matchAll(/\(([a-zA-Z0-9]{1,5})\)/g)].map((l) => ({ label: l[1]!, at: m.index + l.index })));
  const held: (string | undefined)[] = [];
  return labels.map(({ label, at }, n) => {
    let level: number;
    if (/^\d/.test(label)) level = 1;
    else if (/^[A-Z]/.test(label)) level = held[3] && label.toLowerCase() === nextRoman(held[4]) ? 4 : 2;
    else if (/^([a-z])\1$/.test(label) && label !== "ii" && held[4]) level = 5;
    else {
      // "(i)" is a clause under (A), and also the subsection after (h): a clause when it goes on from one, or when "(ii)" follows before "(j)".
      const clause = label === nextRoman(held[3]) && (held[3] !== undefined || held[2] !== undefined || held[1] !== undefined || label !== "i");
      const subsection = held[0] !== undefined && label.length === 1 && label.charCodeAt(0) === held[0].charCodeAt(0) + 1;
      const after = labels.slice(n + 1).find((l) => l.label === "ii" || l.label === String.fromCharCode(label.charCodeAt(0) + 1));
      // A letter at or before the subsection it stands in is an item of a list inside it, not a new subsection.
      const item = held[0] !== undefined && label.length === 1 && label <= held[0];
      level = label.length > 1 && ROMAN.includes(label) ? 3 : clause && (!subsection || (label === "i" ? after?.label === "ii" : true)) ? 3 : item ? 5 : 0;
    }
    held.length = level + 1;
    held[level] = label;
    return { path: held.filter((l): l is string => l !== undefined), at };
  });
}

/**
 * The words of the cited subsection, with the opening words of each level above it: "(d) … shall not be granted …
 * unless" governs "(1)". The level above stands when the deeper one isn't there; null when the section has neither.
 */
function subsectionText(body: string, all: readonly Provision[], levels: readonly string[]): { at: number; text: string } | null {
  for (let n = levels.length; n > 0; n--) {
    const i = all.findIndex((p) => p.path.length === n && p.path.every((l, k) => l === levels[k]));
    if (i === -1) continue;
    const { at, path } = all[i]!;
    const chain = path.slice(0, -1).map((_, k) => all.findLastIndex((p, q) => q < i && p.path.length === k + 1 && p.path.every((l, x) => l === path[x]))).filter((j) => j !== -1);
    const above = chain.map((j, k) => {
      const own = body.slice(all[j]!.at, all[j + 1]!.at);
      return `${stretch(own, 0, LEAD_CHARS)}${j + 1 === (chain[k + 1] ?? i) ? "" : " …"} `;
    });
    return { at, text: `${above.join("")}${stretch(body, at, SUBSECTION_CHARS)}`.replace(/…\s+…/g, "…") };
  }
  return null;
}

/**
 * What of a section the answer is shown: `cited`, the levels of each citation to it. `numbered` is New York's way
 * of printing a subdivision, a line that opens "1.": a cited level is then found where it stands, and shown from there.
 */
export function sectionToShow(body: string, citedLevels: readonly (readonly string[])[], terms: string[], numbered: Numbered = false): string {
  const whole = oneLine(body);
  if (whole.length <= WHOLE_CHARS) return whole;
  const all = provisions(body);
  const numberedText = (levels: readonly string[]) => {
    for (let n = levels.length; n > 0; n--) {
      const at = subsectionStart(body, levels.slice(0, n), numbered);
      if (at >= 0) return { at, text: stretch(body, at, SUBSECTION_CHARS) };
    }
    return null;
  };
  const found = new Map(citedLevels.flatMap((l) => (numbered ? numberedText(l) : subsectionText(body, all, l)) ?? []).map((f) => [f.at, f.text]));
  const cited = [...found].sort(([a], [b]) => a - b).map(([, text]) => text);
  const near = cited.length > 0 ? [] : passagesOf(whole.slice(OPENING_CHARS), terms, STRETCH);
  return [stretch(whole, 0, OPENING_CHARS), ...cited, ...near].join("\n");
}

/** The sections named, read from the Code; empty when none is named, none exists or the Code can't be read. Never throws. */
export async function findStatutes(question: string, notes: ResearchNotes, sources: SourceDeps, signal?: AbortSignal): Promise<FoundStatute[]> {
  const law = sources.lawText;
  if (!law) return [];
  const cites = new Map<string, LawCitation & { levels: string[][] }>();
  for (const c of [question, ...notes.statutes].flatMap(lawCitations)) {
    const id = `${c.corpus}:${c.title}:${c.section}`;
    const had = cites.get(id);
    if (had) had.levels.push(c.subsections);
    else cites.set(id, { ...c, levels: [c.subsections] });
  }
  const terms = [notes.issue, notes.usual, question].filter(Boolean);
  const read = await Promise.all(
    [...cites.values()].slice(0, STATUTES_MAX).map(async (c): Promise<FoundStatute | null> => {
      const ask = (section: string) => soon(law.section({ ...c, section }).catch(() => null), signal, READ_MS);
      let got = await ask(c.section);
      // "§§ 1331-1332" reads as one number: when the Code has none by it, the first of the range is the section cited.
      // Only for "§§": a made-up number with a hyphen of its own must not pass as its base.
      const first = c.section.split("-")[0]!;
      if (c.range && got?.sections.length === 0 && first !== c.section) {
        got = await ask(first);
        c = { ...c, section: first, levels: [] };
      }
      // "VTL § 1192.2" is section 1192, subdivision 2, as New York's lawyers also write it.
      const pointed = /^(\d+)\.(\d+)$/.exec(c.section);
      if (c.corpus === "ny" && got?.sections.length === 0 && pointed) {
        const base = await ask(pointed[1]!);
        if (base && base.sections.length > 0) {
          got = base;
          c = { ...c, section: pointed[1]!, levels: c.levels.map((l) => [pointed[2]!, ...l]) };
        }
      }
      // The text in force: the first the Code prints that has words; a later one is not yet in effect.
      const s: LawSection | undefined = got?.sections.find((x) => x.body !== "" && x.status !== "not_yet" && x.status !== "expired" && x.status !== "repealed") ?? got?.sections.find((x) => x.body !== "") ?? got?.sections[0];
      if (!got || !s) return null;
      return {
        citation: lawCitationText({ corpus: c.corpus, title: c.title, section: c.section }),
        source: lawSourceName(c),
        heading: s.heading,
        text: s.body === "" ? "" : sectionToShow(s.body, c.levels, terms, c.corpus === "fl" ? "lines" : c.corpus === "ny"),
        through: got.release.through,
        ...(got.sections.length > 1 ? { pending: true as const } : {}),
        url: lawSectionUrl(c),
        ...(CAUTIONS[s.status] && s.body !== "" ? { caution: CAUTIONS[s.status]! } : s.status || s.body === "" ? { gone: s.status === "not_yet" ? "not yet in effect" : s.status || "no text" } : {}),
      };
    }),
  );
  return read.filter((s): s is FoundStatute => s !== null);
}
