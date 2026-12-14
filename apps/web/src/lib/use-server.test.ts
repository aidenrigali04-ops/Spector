import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * A "use server" module may export only async functions (and types, which compile away): Next refuses anything
 * else when it builds the page, which no unit test does. A constant exported from calendar/actions.ts once
 * passed every test and broke the calendar in the browser (2026-12-14).
 */

const SRC = fileURLToPath(new URL("..", import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const serverModules = files(SRC).filter((path) => /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(readFileSync(path, "utf8")));

describe('"use server" modules', () => {
  it("are found", () => {
    expect(serverModules.length).toBeGreaterThan(5);
  });

  it("export nothing but async functions and types", () => {
    const allowed = /^export (async function|type |interface |\{ type )/;
    const offenders = serverModules.flatMap((path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => line.startsWith("export ") && !allowed.test(line))
        .map(({ line, i }) => `${relative(SRC, path)}:${i + 1}: ${line.trim()}`),
    );
    expect(offenders).toEqual([]);
  });
});
