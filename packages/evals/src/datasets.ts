import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { z } from "zod";
import { BehaviorCase, CiteCheckCase } from "./schema";

export const DATASETS_DIR = fileURLToPath(new URL("../datasets/", import.meta.url));

export interface LoadResult<T> {
  file: string;
  cases: T[];
  errors: string[];
}

/** Loads a JSONL dataset, validating every line. Invalid lines are reported, never skipped silently. */
export function loadJsonl<T>(file: string, schema: z.ZodType<T>): LoadResult<T> {
  const cases: T[] = [];
  const errors: string[] = [];
  const ids = new Set<string>();
  const lines = readFileSync(DATASETS_DIR + file, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      errors.push(`${file}:${i + 1}: invalid JSON`);
      return;
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      errors.push(`${file}:${i + 1}: ${parsed.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}`);
      return;
    }
    const id = (parsed.data as { id: string }).id;
    if (ids.has(id)) errors.push(`${file}:${i + 1}: duplicate id ${id}`);
    ids.add(id);
    cases.push(parsed.data);
  });
  return { file, cases, errors };
}

/** Ids that appear in more than one dataset file (within a file, `loadJsonl` reports them). */
export function crossFileDuplicates(results: readonly LoadResult<{ id: string }>[]): string[] {
  const firstFile = new Map<string, string>();
  const errors: string[] = [];
  for (const r of results) {
    for (const c of r.cases) {
      const seen = firstFile.get(c.id);
      if (seen !== undefined && seen !== r.file) errors.push(`${r.file}: duplicate id ${c.id} (also in ${seen})`);
      if (seen === undefined) firstFile.set(c.id, r.file);
    }
  }
  return errors;
}

/** Every dataset, validated. Ids must be unique across all files; a clash is reported on the later file. */
export function loadAll() {
  const files = readdirSync(DATASETS_DIR).filter((f) => f.endsWith(".jsonl"));
  const citeCheck = files.filter((f) => f.startsWith("cite-check")).map((f) => loadJsonl(f, CiteCheckCase));
  const behavior = files.filter((f) => f.startsWith("behavior")).map((f) => loadJsonl(f, BehaviorCase));
  for (const error of crossFileDuplicates([...citeCheck, ...behavior])) {
    const file = error.slice(0, error.indexOf(":"));
    [...citeCheck, ...behavior].find((r) => r.file === file)?.errors.push(error);
  }
  return { citeCheck, behavior };
}

/** The fixed sample `--sample N` takes: the first N cases ordered by the SHA-256 of their id. */
export function fixedSample<T extends { id: string }>(cases: readonly T[], n: number): T[] {
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  return [...cases].sort((a, b) => hash(a.id).localeCompare(hash(b.id))).slice(0, n);
}
