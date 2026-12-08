import { z } from "zod";

/**
 * A citation's treatment: whether later authority overruled, reversed or questioned it (PLAN.md §4). Browser-safe:
 * data sources are named (CourtListener, the Library of Congress table); no engine detail lives here.
 * The wording never says "good law" (PLAN.md §1, Green wording).
 */

export const TreatmentSource = z.enum(["loc_table", "courtlistener"]);
export type TreatmentSource = z.infer<typeof TreatmentSource>;

/** One later authority that treats the case negatively or with caution, with the words it was read from. */
export const TreatmentFinding = z.object({
  label: z.enum(["negative", "caution"]),
  /** The signal in plain words: "overruled", "reversed", "questioned". */
  signal: z.string(),
  /** The finding as one plain line: "Overruled by Lawrence v. Texas (2003)". */
  line: z.string(),
  caseName: z.string(),
  /** The later authority's citation, or "" when the source lists none. */
  citation: z.string(),
  year: z.string(),
  url: z.string(),
  /** The passage, word for word from the later opinion's text (checked in code). "" when none was found. */
  quote: z.string(),
  from: TreatmentSource,
});
export type TreatmentFinding = z.infer<typeof TreatmentFinding>;

export const TREATMENT_STATUSES = ["overruled", "negative", "caution", "unconfirmed", "none_found"] as const;

export const TreatmentStatus = z.object({
  status: z.enum(TREATMENT_STATUSES),
  /** The status line the user reads first. */
  line: z.string().min(1),
  /** The day the sources were read (YYYY-MM-DD). */
  asOf: z.string(),
  sources: z.array(TreatmentSource),
  findings: z.array(TreatmentFinding),
  /** Later opinions read, out of `found` CourtListener reported. */
  read: z.number().int().nonnegative(),
  found: z.number().int().nonnegative(),
  /** The honest limits, each one plain line. */
  limits: z.array(z.string()),
});
export type TreatmentStatus = z.infer<typeof TreatmentStatus>;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const yearPart = (year: string) => (year ? ` (${year})` : "");

/** "Overruled by Lawrence v. Texas, 539 U.S. 558 (2003)": a table entry already carries its year. */
export function overruledByLine(overruledBy: string, inPart: boolean): string {
  return `${inPart ? "Overruled in part by" : "Overruled by"} ${overruledBy}`;
}

/**
 * One later opinion's treatment. When that opinion itself did it: "Reversed by X (1990)". When it only reports
 * it: "Overruled, as noted in X (2010)". Caution: "Questioned in X (2015)".
 */
export function findingLine(f: { label: "negative" | "caution"; signal: string; caseName: string; year: string }, byThisOpinion: boolean): string {
  const name = `${f.caseName || "a later opinion"}${yearPart(f.year)}`;
  if (f.label === "caution") return `${sentenceCase(f.signal)} in ${name}`;
  if (f.signal === "superseded") return `Superseded, as noted in ${name}`;
  return byThisOpinion ? `${sentenceCase(f.signal)} by ${name}` : `${sentenceCase(f.signal)}, as noted in ${name}`;
}

export const cautionLine = (n: number) => `Caution: questioned in ${n} later ${plural(n, "opinion", "opinions")}`;

export const unconfirmedLine = (n: number) =>
  `${n} later ${plural(n, "passage", "passages")} may treat this case negatively but couldn't be confirmed. Read ${plural(n, "it", "them")} in CourtListener`;

export const noneFoundLine = (asOf: string) => `No negative treatment found in CourtListener as of ${asOf}`;

export const COVERAGE_LIMIT = "CourtListener's coverage has gaps, and unpublished state decisions are thin.";

export const tableLimit = (through: string) =>
  `The Library of Congress table of overruled decisions runs only through ${through}.`;

export function readLimit(read: number, found: number): string {
  if (found === 0) return "No later opinion in CourtListener cites this case with words like overruled or questioned.";
  if (read >= found) {
    return `Read all ${found} later ${plural(found, "opinion", "opinions")} in CourtListener that ${plural(found, "cites", "cite")} this case with words like overruled or questioned.`;
  }
  return `Read ${read} of ${found} later opinions in CourtListener that cite this case with words like overruled or questioned, most recent and most cited first.`;
}

export const excerptLimit = (n: number) =>
  `${n} of them ${plural(n, "was", "were")} read from a search excerpt only, because the full text couldn't be fetched.`;

export const passageCapLimit = (n: number) => `Only the first ${n} flagged passages were reviewed.`;
