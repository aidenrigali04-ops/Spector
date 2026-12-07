import { createHash } from "node:crypto";
import { fixedSample } from "./datasets";
import { COUNTED_BASES, type CiteCheckCase } from "./schema";

/** The seed `--balanced` uses unless `--seed` is given. */
export const DEFAULT_SEED = "spector-balanced-1";

const rank = (seed: string, key: string) => createHash("sha256").update(`${seed}:${key}`).digest("hex");
const bySeed = <T>(seed: string, items: readonly T[], key: (t: T) => string) =>
  [...items].sort((a, b) => rank(seed, key(a)).localeCompare(rank(seed, key(b))));

/**
 * Takes one item from each group in turn until `n` are taken or every group is empty. Groups keep their order,
 * so a small group gives up its turn once empty and the rest share what it lacks.
 */
function roundRobin<T>(groups: readonly T[][], n: number): T[] {
  const queues = groups.map((g) => [...g]);
  const out: T[] = [];
  while (out.length < n && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      if (out.length >= n) break;
      const next = q.shift();
      if (next !== undefined) out.push(next);
    }
  }
  return out;
}

const groupBy = <T>(items: readonly T[], key: (t: T) => string) => {
  const m = new Map<string, T[]>();
  for (const t of items) m.set(key(t), [...(m.get(key(t)) ?? []), t]);
  return m;
};

/**
 * `--sample N --balanced`: reviewed cases with a label basis that counts (CLAUDE.md), spread as evenly as the
 * data allows across categories and, within a category, across expected outcomes. Deterministic for a given N
 * and seed. Support cases without a human label are eligible; the report marks them provisional.
 */
export function balancedSample(cases: readonly CiteCheckCase[], n: number, seed = DEFAULT_SEED): CiteCheckCase[] {
  const eligible = cases.filter((c) => c.reviewed && COUNTED_BASES.has(c.labelBasis));
  const categories = bySeed(seed, [...groupBy(eligible, (c) => c.category).entries()], ([k]) => `category:${k}`);
  // Each category's cases in the order it gives them out: one expected outcome after another, in turn.
  const ordered = categories.map(([, inCategory]) => {
    const outcomes = bySeed(seed, [...groupBy(inCategory, (c) => c.expectedBadge).entries()], ([k]) => `outcome:${k}`);
    return roundRobin(
      outcomes.map(([, group]) => bySeed(seed, group, (c) => c.id)),
      inCategory.length,
    );
  });
  const picked = new Set(roundRobin(ordered, n));
  return ordered.flat().filter((c) => picked.has(c));
}

/** Cases per category, for the line printed before any call. */
export function sampleCounts(cases: readonly CiteCheckCase[]): Partial<Record<CiteCheckCase["category"], number>> {
  const out: Partial<Record<CiteCheckCase["category"], number>> = {};
  for (const c of cases) out[c.category] = (out[c.category] ?? 0) + 1;
  return out;
}

export interface Selection {
  category?: string;
  sample?: number;
  balanced?: boolean;
  seed?: string;
}

/** `--category <name>`, `--sample N`, `--balanced`, `--seed <s>` from the command line. */
export function parseSelection(args: readonly string[]): Selection {
  const option = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const sel: Selection = {};
  const category = option("--category");
  const sample = option("--sample");
  const seed = option("--seed");
  if (category) sel.category = category;
  if (sample !== undefined) {
    const n = Number(sample);
    if (!Number.isInteger(n) || n <= 0) throw new Error("--sample needs a positive whole number.");
    sel.sample = n;
  }
  if (args.includes("--balanced")) {
    if (sel.sample === undefined) throw new Error("--balanced needs --sample N.");
    sel.balanced = true;
    sel.seed = seed ?? DEFAULT_SEED;
  }
  return sel;
}

/** The cases a selection names: the category filter, then plain `--sample N` (hash order) or the balanced sample. */
export function selectCases(all: readonly CiteCheckCase[], sel: Selection): CiteCheckCase[] {
  let cases = sel.category ? all.filter((c) => c.category === sel.category) : [...all];
  if (sel.sample !== undefined) cases = sel.balanced ? balancedSample(cases, sel.sample, sel.seed) : fixedSample(cases, sel.sample);
  return cases;
}
