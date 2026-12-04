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

export function loadAll() {
  const files = readdirSync(DATASETS_DIR).filter((f) => f.endsWith(".jsonl"));
  return {
    citeCheck: files.filter((f) => f.startsWith("cite-check")).map((f) => loadJsonl(f, CiteCheckCase)),
    behavior: files.filter((f) => f.startsWith("behavior")).map((f) => loadJsonl(f, BehaviorCase)),
  };
}
