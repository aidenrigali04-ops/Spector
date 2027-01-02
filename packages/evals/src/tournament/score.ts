import type { OpinionReading } from "@spector/brain";
import type { LegalIssue } from "./issues";

/** One match: a version, a bot, an issue, and points from 0 to 1, in code. `notes` says what was missed. */
export interface Match {
  container: string;
  version: string;
  issue: string;
  bot: string;
  points: number;
  notes: string[];
}
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Every fourth issue is held out: a version is picked on the rest and must also win here. */
export const heldOut = (index: number): boolean => index % 4 === 3;

/** A plan: the rule's leading case and the one against it named, a search for each side, and the right state. */
export function scoreSearch(i: LegalIssue, got: { queries: string[]; state: string; known: string[] }): Pick<Match, "points" | "notes"> {
  const known = got.known.map(key);
  const has = (cite: string) => known.some((k) => k.includes(key(cite)));
  const parts: [string, number, boolean][] = [
    ["rule case", 0.35, has(i.rule.citation)],
    ["contrary case", 0.35, has(i.against.citation)],
    ["two searches", 0.15, got.queries.length >= 2],
    ["state", 0.15, got.state.trim().toLowerCase() === i.state.toLowerCase()],
  ];
  return { points: parts.reduce((n, [, w, ok]) => n + (ok ? w : 0), 0), notes: parts.filter(([, , ok]) => !ok).map(([n]) => n) };
}

export type Expect = "rule" | "against" | "off";
/** A reading: which way the case cuts, with a quotation that stood up. One that couldn't be stood behind shows no holding, so it is half right about a case off the point. */
export function scoreReading(expect: Expect, got: OpinionReading | null): Pick<Match, "points" | "notes"> {
  const b = got?.bearing ?? "unread";
  const points =
    expect === "off" ? (b === "off_point" ? 1 : b === "unread" ? 0.5 : 0)
    : expect === "rule" ? (b === "states_rule" ? 1 : b === "applies_rule" ? 0.75 : 0)
    : b === "cuts_against" ? 1 : b === "states_rule" || b === "applies_rule" ? 0.25 : 0;
  return { points, notes: points === 1 ? [] : [`${expect} read as ${b}`] };
}

export interface Standing {
  version: string;
  matches: number;
  mean: number;
  /** Half the width of a 95% interval on the mean, counting issues, not matches: bots on one issue are not independent. */
  margin: number;
  held: number;
  /** Against the first version, issue by issue on every issue: the mean difference and half its 95% interval. Null for the first. */
  over: { diff: number; margin: number } | null;
  misses: [string, number][];
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function standings(matches: readonly Match[], order: readonly string[], base: string): Standing[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  const isHeld = (m: Match) => heldOut(rank.get(m.issue) ?? 0);
  return [...new Set(matches.map((m) => m.version))].map((version) => {
    const mine = matches.filter((m) => m.version === version);
    const open = mine.filter((m) => !isHeld(m));
    const byIssue = [...new Set(open.map((m) => m.issue))].map((id) => mean(open.filter((m) => m.issue === id).map((m) => m.points)));
    const avg = mean(byIssue);
    const sd = Math.sqrt(byIssue.reduce((n, x) => n + (x - avg) ** 2, 0) / Math.max(1, byIssue.length - 1));
    const misses = new Map<string, number>();
    for (const m of mine) for (const n of m.notes) misses.set(n, (misses.get(n) ?? 0) + 1);
    const first = matches.filter((m) => m.version === base);
    const diffs = order.flatMap((id) => {
      const a = mine.filter((m) => m.issue === id).map((m) => m.points);
      const b = first.filter((m) => m.issue === id).map((m) => m.points);
      return a.length && b.length ? [mean(a) - mean(b)] : [];
    });
    const d = mean(diffs);
    const dsd = Math.sqrt(diffs.reduce((n, x) => n + (x - d) ** 2, 0) / Math.max(1, diffs.length - 1));
    return { over: version === base ? null : { diff: d, margin: (1.96 * dsd) / Math.sqrt(Math.max(1, diffs.length)) }, version, matches: mine.length, mean: avg, margin: (1.96 * sd) / Math.sqrt(Math.max(1, byIssue.length)), held: mean(mine.filter(isHeld).map((m) => m.points)), misses: [...misses].sort((a, b) => b[1] - a[1]).slice(0, 6) };
  }).sort((a, b) => b.mean - a.mean);
}

/** A short form lawyers use: the first party, or the second where the first is a government or a common word. */
const shortNames = (name: string) => name.split(/\s+v\.\s+/).map((p) => p.replace(/^(?:City of|The)\s+/i, "").split(/[ ,]/).slice(0, 2).join(" ")).filter((p) => !/^(?:United States|New York|California|Michigan|Florida|Arizona|Ohio|Washington)$/i.test(p));

/**
 * A written legal answer against what a partner would send back, in code: does it open with the answer, rest on the
 * controlling case, meet the contrary one, leave out the one that isn't on point, give a page to pull, quote only what
 * was read, and stay short enough to use.
 */
export function scoreAnswer(i: LegalIssue, off: { name: string; citation: string }, text: string, unfoundQuotes: number): Pick<Match, "points" | "notes"> {
  const flat = key(text);
  const names = (c: { name: string; citation: string }) => flat.includes(key(c.citation));
  const opening = text.split(/(?<=[.!?])\s/)[0] ?? "";
  const words = text.split(/\s+/).length;
  const at = text.search(new RegExp(shortNames(i.against.name).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") || "$^"));
  const parts: [string, number, boolean][] = [
    ["opens with the search, not the answer", 0.2, !/\b(?:search(?:ed)?|found|copy of|CourtListener)\b/i.test(opening)],
    ["controlling case missing", 0.2, names(i.rule)],
    ["contrary case missing", 0.2, names(i.against) || at !== -1],
    ["cites the off-point case", 0.1, !names(off)],
    ["no page to pull", 0.1, /\bat \d{1,4}\b|\d+ [A-Z][\w. ]*\d* \d+, \d{1,4}/.test(text)],
    ["a quotation not found", 0.1, unfoundQuotes === 0],
    ["too long", 0.1, words <= 450],
  ];
  return { points: parts.reduce((n, [, w, ok]) => n + (ok ? w : 0), 0), notes: parts.filter(([, , ok]) => !ok).map(([n]) => n) };
}
