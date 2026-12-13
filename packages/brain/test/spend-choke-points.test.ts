import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * No live call can skip the spend ledger. Two rules, checked on the source:
 * 1. Only the two provider files may touch a provider SDK (import it, build a client, or call it).
 * 2. In each provider file, the SDK function is called exactly once, inside the `meteredCall` send callback.
 * A new call site, anywhere in the repo's TypeScript, fails this test.
 */
const REPO = join(import.meta.dirname, "..", "..", "..");
const PROVIDERS = new Set(["packages/brain/src/providers/anthropic.ts", "packages/brain/src/providers/gemini.ts"]);
const ROOTS = ["packages", "apps", "services"];
const SKIP = new Set(["node_modules", ".next", ".turbo", "dist", "build", ".venv", "fixtures", "reports"]);

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.(ts|tsx|mts|cts|js|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const SDK_USE = [
  /from\s+["']@anthropic-ai\/sdk/,
  /from\s+["']@google\/genai/,
  /require\(\s*["'](@anthropic-ai\/sdk|@google\/genai)/,
  /import\(\s*["'](@anthropic-ai\/sdk|@google\/genai)/,
  /new\s+(Anthropic|GoogleGenAI)\s*\(/,
  /\.messages\.(create|parse|stream|countTokens)\s*\(/,
  /\.models\.(generateContent|generateContentStream)\b/,
  /api\.anthropic\.com|generativelanguage\.googleapis\.com/,
];

describe("spend choke points", () => {
  const files = ROOTS.flatMap((r) => sources(join(REPO, r)));

  it("finds the repo's sources", () => {
    expect(files.length).toBeGreaterThan(50);
    for (const p of PROVIDERS) expect(files.map((f) => relative(REPO, f))).toContain(p);
  });

  it("only the provider files touch a provider SDK", () => {
    const offenders = files
      .filter((f) => !PROVIDERS.has(relative(REPO, f)))
      .filter((f) => {
        const text = readFileSync(f, "utf8");
        return SDK_USE.some((re) => re.test(text));
      })
      .map((f) => relative(REPO, f));
    expect(offenders).toEqual([]);
  });

  it("the Gemini provider calls its SDK once, inside meteredCall", () => {
    for (const [file, fn] of [
      ["packages/brain/src/providers/gemini.ts", "this.#generate("],
    ] as const) {
      const text = readFileSync(join(REPO, file), "utf8");
      expect(text.split(fn).length - 1, `${file}: calls of ${fn}`).toBe(1);
      const call = text.indexOf("meteredCall(");
      const send = text.indexOf(`() =>\n          ${fn}`);
      expect(call, `${file}: meteredCall`).toBeGreaterThan(0);
      expect(send, `${file}: ${fn} as the send callback`).toBeGreaterThan(call);
      // Nothing else in the file calls the SDK object's methods directly.
      const direct = (text.match(/\b(c|client)\.(beta|models)\.[a-zA-Z.]+\(/g) ?? []).filter((m) => !m.endsWith(".bind("));
      expect(direct).toEqual([]);
    }
  });

  it("every SDK call in the Anthropic provider sits inside a meteredCall send callback", () => {
    // A structured answer over the non-streamed output ceiling goes by stream, so the structured send
    // callback picks `#stream` or `#parse`; the text send callback streams. Each call must be metered.
    const text = readFileSync(join(REPO, "packages/brain/src/providers/anthropic.ts"), "utf8");
    const calls = [...text.matchAll(/this\.#(parse|stream)\(/g)].map((m) => m.index);
    expect(calls).toHaveLength(3);
    for (const at of calls) {
      const call = text.lastIndexOf("meteredCall(", at);
      expect(call, `SDK call at ${at} follows a meteredCall`).toBeGreaterThan(0);
      // The call is inside that meteredCall's send callback: its usage reader (the last argument) comes after it.
      const between = text.slice(call, at);
      expect(between, `SDK call at ${at} is in the send callback`).toContain("() => {");
      expect(between).not.toContain("anthropicUsage,");
    }
    const direct = (text.match(/\b(c|client)\.(beta|models)\.[a-zA-Z.]+\(/g) ?? []).filter((m) => !m.endsWith(".bind("));
    expect(direct).toEqual([]);
  });
});
