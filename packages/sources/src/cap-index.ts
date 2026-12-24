import { z } from "zod";
import { cached } from "./cached";
import { CAP_REPORTER_SLUGS } from "./cap-reporters";
import { fetchJson, type SourceDeps } from "./http";
import { fail, ok, type SourceResult } from "./result";

/**
 * One volume of Harvard's Caselaw Access Project as a list of what is printed on which pages, for the site's free
 * citation checker. `getCapVolume` serves the product's cite check, which looks for the case that starts on a page and
 * can leave out a case whose pages it can't read; this list answers "whose case is on this page?", where a case left
 * out would turn into "nothing is printed there". So an entry that can't be placed is never dropped in silence: the
 * list then says it isn't complete.
 */

export interface VolumeCase {
  first: number;
  last: number;
  /** The short name, as a brief would write it. */
  name: string;
  /** The caption as printed, cut at a word when long; empty when it adds nothing to `name`. */
  full: string;
  /** The year it was decided; 0 when the record has none. */
  year: number;
  /** The court's short name ("9th Cir."). */
  court: string;
  /** The same decision in other printed books ("119 S. Ct. 662"). */
  also: string[];
}

export interface VolumeIndex {
  /** False when some entry of the volume couldn't be placed on a page, so an empty page proves nothing. */
  complete: boolean;
  cases: VolumeCase[];
}

const CAP_BASE = "https://static.case.law";
const TTL_SECONDS = 30 * 24 * 60 * 60;
const CAPTION_MAX = 240;

const entry = z.object({
  name: z.string().catch(""),
  name_abbreviation: z.string().catch(""),
  decision_date: z.string().catch(""),
  first_page: z.coerce.string(),
  last_page: z.coerce.string().catch(""),
  citations: z.array(z.object({ cite: z.string(), type: z.string().catch("") })).catch([]),
  court: z.object({ name: z.string().catch(""), name_abbreviation: z.string().catch("") }).catch({ name: "", name_abbreviation: "" }),
});

/** The first number on a page label: "1291", "145-155" and "*412" have one, front matter ("xxi") has none. */
function pageOf(label: string): number | null {
  const digits = /\d+/.exec(label)?.[0];
  return digits && digits.length <= 5 ? Number(digits) : null;
}

/** The last number on it, so a label that is a range ends where the range does. */
function endOf(label: string): number | null {
  const all = label.match(/\d+/g);
  const digits = all?.at(-1);
  return digits && digits.length <= 5 ? Number(digits) : null;
}

const plain = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");

function caption(full: string, short: string): string {
  const text = plain(full);
  if (same(text, short)) return "";
  if (text.length <= CAPTION_MAX) return text;
  return `${text.slice(0, CAPTION_MAX).replace(/\s+\S*$/, "")}…`;
}

/** Reads Harvard's list of a volume's cases. Exported for its test. */
export function readVolumeIndex(raw: unknown): VolumeIndex | null {
  if (!Array.isArray(raw)) return null;
  const cases: VolumeCase[] = [];
  let complete = true;
  for (const item of raw) {
    const parsed = entry.safeParse(item);
    const first = parsed.success ? pageOf(parsed.data.first_page) : null;
    if (!parsed.success || first === null) {
      complete = false;
      continue;
    }
    const c = parsed.data;
    const end = endOf(c.last_page) ?? endOf(c.first_page) ?? first;
    const name = plain(c.name_abbreviation) || plain(c.name).slice(0, CAPTION_MAX);
    const year = /^(1[6-9]|20)\d\d/.exec(c.decision_date)?.[0];
    cases.push({
      first,
      last: Math.max(first, end),
      name,
      full: caption(c.name, name),
      year: year ? Number(year) : 0,
      court: plain(c.court.name_abbreviation) || plain(c.court.name),
      also: c.citations.filter((x) => x.type === "parallel").map((x) => plain(x.cite)),
    });
  }
  cases.sort((a, b) => a.first - b.first || a.last - b.last);
  return { complete, cases };
}

/** `slug` is static.case.law's name for the reporter ("f3d"); anything it doesn't publish is refused before a request. */
export async function getVolumeIndex(slug: string, volume: number, deps: SourceDeps): Promise<SourceResult<VolumeIndex>> {
  if (!CAP_REPORTER_SLUGS.has(slug)) return fail("unknown_reporter", `CAP does not publish "${slug}"`);
  if (!Number.isInteger(volume) || volume < 1 || volume > 9999) return fail("not_found", `"${volume}" is not a volume number`);
  return cached(deps, `cap:index:${slug}:${volume}`, TTL_SECONDS, async () => {
    const res = await fetchJson(`${CAP_BASE}/${slug}/${volume}/CasesMetadata.json`, deps);
    if (!res.ok) return res;
    const index = readVolumeIndex(res.value);
    return index ? ok(index) : fail("unavailable", "unexpected CAP metadata shape");
  });
}
