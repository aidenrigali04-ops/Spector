import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

/*
 * `/try` is open to anyone, so it can't reach the workspace: no database, no model, no server action, anywhere in what
 * it imports. This walks every import from the demo's own files, and the files those import, and so on.
 */
const src = fileURLToPath(new URL("../../", import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : []));

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(src, spec.slice(2)) : join(dirname(from), spec);
  return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((p) => existsSync(p) && statSync(p).isFile()) ?? null;
}

it("reaches no database, model, server code or server action", () => {
  const queue = [...files(join(src, "components/try")), ...files(join(src, "app/(paper)/(try)"))];
  const seen = new Set(queue);
  expect(queue.length).toBeGreaterThan(20);
  const bad: string[] = [];
  while (queue.length > 0) {
    const file = queue.pop()!;
    const code = readFileSync(file, "utf8");
    const name = relative(src, file);
    if (/^\s*["']use server["']/m.test(code)) bad.push(`${name} is a server action file`);
    if (name.startsWith("server/")) bad.push(`${name} is server code`);
    // A type-only import is gone from what ships.
    const specs = [...code.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => (m[1] ?? m[2])!);
    for (const spec of specs) {
      if (/^@spector\/(db|brain|evals)\b|^server-only$|^next\/headers$|^@supabase\/|^@anthropic-ai\//.test(spec)) bad.push(`${name} imports ${spec}`);
      if (!/^(@\/|\.)/.test(spec) || spec.endsWith(".css")) continue;
      const next = resolve(file, spec);
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  expect(bad).toEqual([]);
});

it("sends nothing anywhere: no fetch in the demo's own files", () => {
  for (const f of files(join(src, "components/try"))) expect(readFileSync(f, "utf8"), relative(src, f)).not.toMatch(/\bfetch\(|sendBeacon|XMLHttpRequest|localStorage/);
});
