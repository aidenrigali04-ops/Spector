import { flat } from "../words";
import { changesNothing, clauses, MARKS, TO_A_CHOICE, type Marked } from "./after";
import { noes, type Span } from "./certain";

/*
 * What was typed that no part of a request took up (Invoicing, Slice 6e), which the person is told as they typed it.
 * Small words aren't worth telling where they ask for the invoice or join its parts, and only there: "that's on us" and
 * "or so" are nothing but small words.
 */

/** Words that say nothing by themselves. */
export const NOT_MISSED = new Set(
  "a about add all also amount an and any anything apart are as at be bill billable billed billing bills but by can case charge charged charging charges client cost costs could courtesy create discount do don't dont draft due entries everything except else exclude excluding expense expenses fee fees firm flat for from full get give goes going hello her hey hi him his hours i in include including invoice invoiced is it its just keep leave leaving less let lets make matter me memo minus my need new next no not note nothing of off omit on one only open or our out outstanding over payable please plus prepare put recorded rest same saying say set should skip so some start subtract take terms thank thanks that the their them then there these they this those time to together total unbilled us use usual want waive was we were which with without work would write you your".split(" "),
);
/** Those of them that ask for an invoice, say which work or lead up to a part. */
const ASKING = new Set(
  "a about add all also amount an and any anything as at bill billable bills can case charge client cost costs could create do draft due entries everything expense expenses fee fees flat for from full get give hello her hey hi him his hours i in include including invoice let lets make matter me memo my need new note of on open our out outstanding payable please plus prepare put recorded set start terms thank thanks the their them then this time to together total unbilled use usual want we with work would write you your".split(" "),
);
/** "Bill them on the Hartwell matter", and not "on us" or "on me". */
const ON = /(?<![\p{L}'])on(?!\p{L})(?!\s+(?:(?:the|their|this|a|an|his|her|our|my|new)\s+)*(?:invoice|bill|matter|case|draft)\b|(?:\s+(?:the|their|this|his|her))*\s*$)/u;
const wordsIn = (s: string) => [...s.matchAll(/[\p{L}\p{N}]+(?:'\p{L}+)?/gu)];
const KIND = /(?<![\p{L}'])(?:only|just|not|no|without|except|excluding|exclude|leave|leaving|skip|omit|out|time|hours?|fees?|expenses?|costs?|disbursements?)(?![\p{L}'])/gu;

/** Whether small words between two parts ask for the invoice, or lead up to the part after them. */
function asks(said: string, toAChoice: boolean, kind: boolean): boolean {
  const s = said.replace(/^'s\b/, "");
  return (toAChoice && TO_A_CHOICE.test(s)) || (!ON.test(s) && wordsIn(kind ? s.replace(KIND, " ") : s).every((w) => ASKING.has(w[0]) || ASKING.has(w[0].replace(/'s$/, ""))));
}

/**
 * The stretches that no part took up, each as it was typed. `marks` is the line with its parts written over. `quiet` is
 * where the choices and the discount stand, and `kind` is whether the time or the expenses were left out.
 */
export function unused(typed: string, marks: Marked, known: ReadonlySet<string>, quiet: readonly Span[], kind: boolean): string[] {
  const line = flat(typed);
  const taken = (at: number) => marks.named[at] !== line[at];
  // "No charge" is made of small words, and it's never passed over.
  const told = noes(line, taken, quiet, kind);
  for (const c of clauses(marks.named)) {
    const all = marks.named.slice(c.from, c.to);
    if (changesNothing(all) || changesNothing(marks.plain.slice(c.from, c.to))) continue;
    const parts = [...all.matchAll(MARKS)];
    for (let i = 0; i <= parts.length; i++) {
      const [before, after] = [parts[i - 1], parts[i]];
      const from = c.from + (before ? before.index + before[0].length : 0);
      let said = marks.named.slice(from, after ? c.from + after.index : c.to);
      // What stands around an amount or the discount was read with it. "With" and "including" are as far back as that goes.
      if (/[\uE004\uE006\uE007]$/.test(before?.[0] ?? "")) continue;
      if (/^[\uE004\uE006\uE007]/.test(after?.[0] ?? "")) said = /^.*(?=(?<![\p{L}'])(?:with|including)(?![\p{L}']))/u.exec(said)?.[0] ?? "";
      const its = wordsIn(said);
      const says = its.flatMap((w, n) => (NOT_MISSED.has(w[0]) || NOT_MISSED.has(w[0].replace(/'s$/, "")) || known.has(w[0]) ? [] : [n]));
      const toAChoice = after?.[0].startsWith("\uE005") ?? false;
      const passes = (some: string) => asks(some, toAChoice, kind);
      if (!its.length || (!says.length && passes(said))) continue;
      const [first, last] = [says.length ? its[says[0]!]! : its[0]!, says.length ? its[says.at(-1)!]! : its.at(-1)!];
      // The small words beside those that say something, when they do as well: "keep the copies off".
      const lead = said.slice(0, first.index);
      const lo = says.length && passes(lead) && !/(?<![\p{L}'])on(?:\s+the)?\s*$/u.test(lead) ? null : its[0]!.index;
      const hi = says.length && passes(said.slice(last.index + last[0].length)) ? null : its.at(-1)!.index + its.at(-1)![0].length;
      if (lo === null && hi === null) continue;
      const x = { from: from + (lo ?? first.index), to: from + (hi ?? last.index + last[0].length) };
      if (!told.some((t) => x.from < t.to && t.from < x.to)) told.push(x);
    }
  }

  const shown = typed.replace(/\s+/g, " ").trim();
  const left: string[] = [];
  let [from, to] = [-1, 0];
  const close = () => {
    if (from >= 0) left.push(shown.slice(from, to));
    from = -1;
  };
  for (const m of line.matchAll(/[\p{L}\p{N}]+(?:'\p{L}+)?/gu)) {
    const word = m[0].replace(/'s$/, "");
    const its = told.find((x) => m.index >= x.from && m.index < x.to);
    if (its) {
      if (from !== its.from) close();
      [from, to] = [its.from, its.to];
    } else if (taken(m.index)) close();
    // Between two that count, a small word is part of the stretch.
    else if (NOT_MISSED.has(m[0]) || NOT_MISSED.has(word)) continue;
    else if (known.has(word)) close();
    else {
      const between = from < 0 ? "" : line.slice(to, m.index);
      // A comma parts two things asked for, but not a day and its year. "10.5" is one figure.
      if ((/[.;\n]/.test(between) && between !== ".") || (/,\s/.test(between) && !/^\d{4}$/.test(word))) close();
      const end = m.index + m[0].length;
      [from, to] = [from >= 0 ? from : line[m.index - 1] === "$" ? m.index - 1 : m.index, line[end] === "%" ? end + 1 : end];
    }
  }
  close();
  return left;
}
