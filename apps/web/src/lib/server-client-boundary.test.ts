import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A server module that imports a "use client" module gets client references, not values: a component works
 * (React renders the reference), but calling a function or reading a constant from it fails at runtime. That
 * crashed every matter page once (`personName` from a client file). Every `import "server-only"` file may
 * take only components (PascalCase) and types from a "use client" module. So may every module the server
 * renders by position: the app router's `page.tsx`, `layout.tsx` and kin, and each module without "use
 * client" that a server module imports (followed to the client boundary).
 */

const SRC = resolve(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? join(SRC, spec.slice(2))
    : spec.startsWith(".")
      ? resolve(dirname(from), spec)
      : null;
  if (!base) return null;
  for (const candidate of [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    join(base, "index.tsx"),
    join(base, "index.ts"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

const isClient = (path: string) =>
  /^\s*(\/\/[^\n]*\n\s*)*["']use client["']/.test(readFileSync(path, "utf8"));

/** The value names a file imports from each module (type-only imports and `type X` specifiers left out). */
function valueImports(source: string): { spec: string; names: string[] }[] {
  const out: { spec: string; names: string[] }[] = [];
  for (const m of source.matchAll(/^import\s+(?!type\s)([\s\S]*?)\s+from\s+["']([^"']+)["'];?/gm)) {
    const clause = m[1]!;
    const names: string[] = [];
    const braces = clause.match(/\{([\s\S]*)\}/);
    if (braces) {
      for (const part of braces[1]!
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean)) {
        if (part.startsWith("type ")) continue;
        names.push(part.split(/\s+as\s+/).at(-1)!);
      }
    }
    const head = clause
      .replace(/\{[\s\S]*\}/, "")
      .replace(/,/g, " ")
      .trim();
    if (head) names.push(...head.split(/\s+/).filter((n) => n !== "*" && n !== "as"));
    out.push({ spec: m[2]!, names });
  }
  return out;
}

describe("server modules and client modules", () => {
  const serverFiles = files(SRC).filter((f) =>
    /^\s*import\s+["']server-only["']/m.test(readFileSync(f, "utf8")),
  );

  /** Server files by position: route segment files, then whatever non-client module a server module imports. */
  const reachable = (() => {
    const seen = new Set<string>();
    const queue = files(SRC).filter(
      (f) =>
        serverFiles.includes(f) ||
        (f.startsWith(join(SRC, "app") + "/") &&
          /\/(page|layout|template|not-found|default|loading)\.tsx$/.test(f) &&
          !isClient(f)),
    );
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const { spec } of valueImports(readFileSync(file, "utf8"))) {
        const target = resolveImport(file, spec);
        if (target && !isClient(target) && !seen.has(target)) queue.push(target);
      }
    }
    return [...seen];
  })();

  it("follows the server side past the server-only files: pages, layouts and the plain modules they import", () => {
    expect(reachable.some((f) => f.endsWith("app/(paper)/(auth)/sign-in/screens.tsx"))).toBe(true);
    expect(reachable.some((f) => f.endsWith("components/modules/shared.tsx"))).toBe(true);
    expect(reachable.length).toBeGreaterThan(serverFiles.length);
  });

  it("finds the server-only screens", () => {
    expect(serverFiles.some((f) => f.endsWith("components/firm/matter-screens.tsx"))).toBe(true);
  });

  it('a server module (server-only, or server by position) takes only components and types from a "use client" module', () => {
    const wrong: string[] = [];
    for (const file of reachable) {
      for (const { spec, names } of valueImports(readFileSync(file, "utf8"))) {
        const target = resolveImport(file, spec);
        if (!target || !isClient(target)) continue;
        for (const name of names)
          if (!/^[A-Z][A-Za-z0-9]*$/.test(name) || /^[A-Z0-9_]+$/.test(name))
            wrong.push(`${file.slice(SRC.length + 1)}: ${name} from ${spec}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
