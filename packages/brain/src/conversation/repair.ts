import type { CitationView, QuotedPassage } from "@spector/core";
import type { CheckEvent } from "./check-answer";
import type { FoundCases } from "./contracts";

/**
 * The challenge a finished legal answer meets before the member is given it as final: what a partner would send back.
 * Found in code, from the citation checks and from what the search read, never from a model's opinion of its own work.
 */
export interface Problem {
  /** What is wrong and what to do, for the rewrite. Our words, with names from the record. */
  say: string;
  /** How much it matters: a rewrite is kept only when its total is lower. */
  weight: number;
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** The short name a case goes by: its first party's words. */
const firstParty = (name: string) => name.split(/\s+v\.?\s+/i)[0]!.replace(/,.*$/, "").trim();
const SAYS_OVERRULED = /\b(?:overrul|abrogat|supersed|no longer good law|no longer stands)/i;

/** Whether the text names the case: by a citation, or by its first party's name as a whole word. */
function cites(text: string, c: FoundCases["cases"][number]): boolean {
  const flat = key(text);
  if ([c.citation, ...(c.citations ?? [])].some((x) => flat.includes(key(x)))) return true;
  return false;
}

const failed = (v: CitationView, kind: "existence" | "metadata" | "quote_fidelity" | "proposition_support") => v.checks[kind]?.outcome === "fail";

export function problemsIn(text: string, quotes: readonly QuotedPassage[], checks: readonly CheckEvent[], found: FoundCases): Problem[] {
  const out: Problem[] = [];
  const seen = new Set<string>();
  const add = (id: string, say: string, weight: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ say, weight });
  };
  for (const e of checks) {
    if (e.type !== "mention") continue;
    const v = e.citation;
    if (failed(v, "existence")) add(`x:${key(e.text)}`, `The case "${e.text}" could not be found at that citation. Take it out, and rest the point on a found case or say the authority still has to be found.`, 10);
    else if (failed(v, "metadata")) add(`m:${key(e.text)}`, `The citation "${e.text}" does not match the case's record (${v.checks.metadata?.reason ?? "its name, court or year differs"}). Correct it from <found_cases>, or take it out.`, 6);
    if (failed(v, "proposition_support")) add(`s:${key(e.text)}`, `"${e.text}" was read and does not support what the answer cites it for${v.proposition ? ` ("${v.proposition}")` : ""}. Say what it does hold, or take it off that point.`, 8);
    if (failed(v, "quote_fidelity")) add(`q:${key(e.text)}`, `The words quoted from "${e.text}" are not in the opinion. Quote it exactly as given in <found_cases>, or say it without quotation marks.`, 6);
  }
  for (const q of quotes) if (!q.found) add(`u:${key(q.text)}`, `The quotation "${q.text}" was not found in anything read for this answer. Say it without quotation marks, or quote a passage exactly.`, 4);
  for (const c of found.cases) {
    if (!c.overruled || !cites(text, c)) continue;
    // Said beside the case, not anywhere in the answer.
    const at = text.indexOf(firstParty(c.name));
    const near = at === -1 ? text : text.slice(Math.max(0, at - 200), at + 500);
    if (!SAYS_OVERRULED.test(near)) add(`o:${key(c.citation)}`, `${c.name}, ${c.citation} was ${c.standing}. Never rest a point on it: say it was overruled, or leave it out.`, 10);
  }
  // Contrary authority the search read and the answer leaves out: a lawyer has to meet it, and may have to disclose it.
  const against = found.cases.filter((c) => c.bearing === "cuts_against" && !c.overruled);
  if (against.length > 0 && !against.some((c) => cites(text, c))) {
    const c = against[0]!;
    add("against", `The answer leaves out authority that cuts the other way: ${c.name}, ${c.citation} (${c.holding}). Give it, say how much weight it carries, and how it is met or distinguished.`, 5);
  }
  return out;
}

export const totalOf = (problems: readonly Problem[]): number => problems.reduce((n, p) => n + p.weight, 0);
