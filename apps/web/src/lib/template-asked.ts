import { fold } from "@spector/core";

/** What people call a template by another name than its own. */
const ALSO_CALLED: readonly (readonly [name: RegExp, said: RegExp])[] = [
  [/^engagement letter$/, /\b(?:engagement agreement|retainer)\b/],
  [/\bnda\b/, /\b(?:nda|non-?disclosure|confidentiality agreement)\b/],
];

/** The one template the words ask for: "an engagement letter", "an NDA". The firm's own before Spector's; null when several would do. */
export function templateAsked<T extends { name: string; source: string }>(words: string, templates: readonly T[]): T | null {
  const said = fold(words);
  const named = templates.filter((t) => said.includes(fold(t.name)));
  // "Flat fee agreement" was said, not "Fee agreement".
  const longest = Math.max(...named.map((t) => t.name.length));
  const asked = named.length > 0 ? named.filter((t) => t.name.length === longest) : templates.filter((t) => ALSO_CALLED.some(([name, called]) => name.test(fold(t.name)) && called.test(said)));
  const own = asked.filter((t) => fold(t.source) === "firm");
  return own.length === 1 ? own[0]! : asked.length === 1 ? asked[0]! : null;
}
