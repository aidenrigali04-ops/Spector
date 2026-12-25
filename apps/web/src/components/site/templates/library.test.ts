import { describe, expect, it } from "vitest";
import { findArea } from "../find/areas";
import { captionFacts } from "./caption";
import { exampleOf, findTemplate, sheetOf, TEMPLATES, titleParts, type Template } from "./catalog";
import { plain, resolve, wholeText, type Sheet, type Values } from "./format";
import { SHELVES } from "./library";
import { wordParts } from "./word";

/*
 * Reads every template in the library. A new one passes when someone can fill it in, whichever choices they make,
 * without meeting a blank nobody asks for, a section number that points nowhere, or a link to a page that isn't there.
 */

interface Seen {
  blanks: Set<string>;
  refs: Set<string>;
  conditions: { id: string; is: string[] | null }[];
}
type Part = { blank?: string; ref?: string; bold?: Part[]; italic?: Part[]; when?: Seen["conditions"][number]; nodes?: Part[] };

function look(nodes: Part[], seen: Seen) {
  for (const n of nodes) {
    if (n.blank) seen.blanks.add(n.blank);
    if (n.ref) seen.refs.add(n.ref);
    if (n.when) seen.conditions.push(n.when);
    look([...(n.bold ?? []), ...(n.italic ?? []), ...(n.nodes ?? [])], seen);
  }
}
function read({ blocks, fields }: Sheet): Seen {
  const seen: Seen = { blanks: new Set(), refs: new Set(), conditions: [] };
  for (const b of blocks) {
    look([...b.nodes, ...(b.cells ?? []).flat()] as Part[], seen);
    seen.conditions.push(...b.when);
    if (b.k === "caption") for (const id of ["court", ...(fields.some((f) => f.id === "matter") ? ["matter"] : ["plaintiff", "defendant"]), "case_no"]) seen.blanks.add(id);
  }
  return seen;
}

/** The answers that matter: the examples, then each choice switched to each of its other options. */
function answers(sheet: Sheet): Values[] {
  const example = exampleOf(sheet);
  return [example, ...sheet.fields.flatMap((f) => (f.kind === "choice" ? f.options.filter((o) => o.value !== f.standard).map((o) => ({ ...example, [f.id]: o.value })) : []))];
}

/** Word reads the marks of a paragraph, a run, a table and a list only in this order. */
const ORDER: Record<string, string[]> = {
  "w:pPr": ["pStyle", "keepNext", "pageBreakBefore", "numPr", "pBdr", "tabs", "spacing", "ind", "jc", "outlineLvl"],
  "w:rPr": ["rFonts", "b", "i", "caps", "color", "sz", "szCs", "shd", "lang"],
  "w:tblPr": ["tblW", "tblBorders", "tblLayout", "tblCellMar"],
  "w:tcPr": ["tcW", "tcBorders"],
  "w:tcBorders": ["top", "left", "bottom", "right"],
  "w:tblBorders": ["top", "left", "bottom", "right", "insideH", "insideV"],
  "w:abstractNum": ["nsid", "multiLevelType", "lvl"],
  "w:lvl": ["start", "numFmt", "lvlText", "lvlJc", "pPr", "rPr"],
  "w:numbering": ["abstractNum", "num"],
};

/** What would make Word call a file unreadable: a tag that never closes, a bare "&", or marks out of their order. */
function unreadable(xml: string): string | null {
  const open: { name: string; at: number }[] = [];
  for (const [, closes, name, alone] of xml.replace(/<\?xml[^>]*\?>/, "").matchAll(/<(\/?)([\w:]+)[^<>]*?(\/?)>/g)) {
    if (closes) {
      if (open.pop()?.name !== name) return `</${name}> closes something else`;
      continue;
    }
    const inside = open.at(-1);
    const order = inside && ORDER[inside.name];
    if (order) {
      const at = order.indexOf(name!.slice(2));
      if (at < inside.at) return `${name} out of order in ${inside.name}`;
      inside.at = at;
    }
    if (!alone) open.push({ name: name!, at: 0 });
  }
  return open.length ? `<${open.at(-1)!.name}> never closes` : (/&(?!(amp|lt|gt|quot);).{0,12}/.exec(xml)?.[0] ?? null);
}

/** Words from two blanks or choices with no space between them. "15th" and "Rule 6(b)(1)" are meant that way. */
const runTogether = (before: string, after: string) => (/[\p{L}\d.,;:)]$/u.test(before) && /^(?!(st|nd|rd|th)\b)\p{L}/u.test(after)) || (/[\p{L}.,;:]$/u.test(before) && /^[\d(]/.test(after));

const LEGALESE = /\b(hereinafter|witnesseth|whereas|heretofore|aforesaid|aforementioned|hereunto|thereunto|party of the first part|know all men)\b/i;

/** Everything wrong with one template, in words. */
function wrongWith(t: Template): string[] {
  const out: string[] = [];
  const say = (wrong: unknown, what: string) => wrong && out.push(what);
  say(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(t.slug) || SHELVES.some((s) => s.slug === t.slug) || t.slug === "pages", "its address is taken or badly written");
  say(titleParts(t.title).filter((p) => p.italic).length !== 1, "its title sets one part in italics");
  say(t.name.length > 58, `its name is long: ${t.name.length}`);
  say(t.use.length > 150 || !t.use.endsWith("."), `what it's for is one sentence of up to 150 letters: ${t.use.length}`);
  say(!findArea(t.area), `no such kind of lawyer: ${t.area}`);
  say(!t.when.length, "it doesn't say when to use it");
  say(!t.also.length, "it has no other names to be found by");
  for (const l of t.law) say(!/^https:\/\//.test(l.url) || !l.cite, `a law without a link: ${l.about}`);
  for (const s of t.states) say(!s.note, `a state without a note: ${s.state}`);
  for (const q of t.questions) say(!q.q.endsWith("?") || !q.a, `a question without an answer: ${q.q}`);
  for (const slug of t.with) say(!findTemplate(slug) || slug === t.slug, `goes with one that isn't there: ${slug}`);
  for (const line of [...t.when, ...t.not, t.sign, ...t.questions.map((q) => q.a), ...t.states.map((s) => s.note)]) for (const [, slug] of line.matchAll(/\[([a-z0-9-]+)\]/g)) say(!findTemplate(slug!), `links to one that isn't there: ${slug}`);

  const sheet = sheetOf(t);
  const fields = new Map(sheet.fields.map((f) => [f.id, f]));
  const keys = new Set(sheet.blocks.map((b) => b.key));
  const seen = read(sheet);
  say(fields.size !== sheet.fields.length, "two blanks share a name");
  say(new Set(sheet.fields.map((f) => f.label)).size !== sheet.fields.length, "two blanks share a label");
  for (const id of seen.blanks) say(!fields.has(id), `a blank nobody asks for: ${id}`);
  for (const id of seen.refs) say(!keys.has(id), `points to a part that isn't there: ${id}`);
  for (const f of sheet.fields) {
    say(!f.group, `a blank under no heading: ${f.id}`);
    say(f.label.length > 60, `a long label: ${f.label}`);
    const used = seen.blanks.has(f.id) || seen.conditions.some((c) => c.id === f.id);
    say(!used, `a blank the document never uses: ${f.id}`);
    if (f.kind === "choice") {
      say(f.options.length < 2, `a choice of one: ${f.id}`);
      say(new Set(f.options.map((o) => o.value)).size !== f.options.length, `a choice with the same answer twice: ${f.id}`);
    }
  }
  for (const c of seen.conditions) {
    const f = fields.get(c.id);
    if (!f) out.push(`depends on a blank nobody asks for: ${c.id}`);
    else if (c.is && f.kind === "choice") for (const v of c.is) say(!f.options.some((o) => o.value === v), `depends on an answer nobody can give: ${c.id}=${v}`);
    else if (c.is && f.kind === "blank") out.push(`compares a blank to a word: ${c.id}`);
  }

  for (const a of [...answers(sheet), {}]) {
    const pieces = resolve(sheet, a);
    const lines = pieces.flatMap((p) => p.lines);
    const words = wholeText(pieces);
    const notes = pieces.flatMap((p) => p.notes).map(plain).join("\n");
    for (const l of lines) for (const r of [...l.runs, ...(l.cells ?? []).flat()]) say(r.empty && a[r.from!] !== undefined && fields.get(r.from!)?.kind === "blank" && (fields.get(r.from!) as { example: string }).example, `an example that doesn't show: ${r.from}`);
    for (const rs of lines.flatMap((l) => [l.runs, ...(l.cells ?? [])]))
      rs.forEach((r, i) => say(r.from !== rs[i - 1]?.from && runTogether(rs[i - 1]?.text ?? "", r.text), `words run together: ${rs[i - 1]?.text.slice(-24)}${r.text.slice(0, 24)}`));
    say(sheet.blocks.some((b) => b.k === "sign") && !lines.some((l) => l.k === "sign"), "nobody signs it with one of these choices");
    say(LEGALESE.test(words), `legalese: ${LEGALESE.exec(words)?.[0]}`);
    const stray = /.{0,30}(\bundefined\b|\[object|  \w|[^.]\.\.(?!\.)| ,|,,|\{|\}|\w {2,}\w).{0,20}/.exec(words);
    say(stray, `stray marks: ${stray?.[0]}`);
    // "your case against Ridgeline Builders: where things stand" needs {^matter}.
    for (const l of lines) {
      let before = "";
      for (const r of l.runs) {
        const opens = before ? /[.!?]["”]?\s$/.test(before) : ["title", "heading", "plain", "part", "para", "center", "right"].includes(l.k);
        say(opens && /^[(“]*\p{Ll}/u.test(r.text), `opens in lower case: ${before.slice(-20)}${r.text.slice(0, 40)}`);
        before += r.text;
      }
    }
    const backwards = /.{0,20}((^|[\s(])”|“([\s.,;:)]|$)).{0,20}/m.exec(words);
    say(backwards, `a quote the wrong way round: ${backwards?.[0]}`);
    say(lines.some((l) => !["sign", "witness", "notary", "caption", "row", "head"].includes(l.k) && !plain(l.runs).trim()), "an empty line");
    say(/\{|\}|\*\*/.test(notes), "stray marks in a note");
    const files = wordParts({ name: t.name, kind: t.kind, pieces, facts: captionFacts(sheet.fields, a) });
    for (const [path, xml] of Object.entries(files)) say(unreadable(xml), `Word couldn't read ${path}: ${unreadable(xml)}`);
  }
  if (t.kind === "contract" || t.kind === "will" || t.kind === "record") say(sheet.blocks[0]?.k !== "title", "it doesn't open with its title");
  if (t.kind === "court") say(!sheet.blocks.some((b) => b.k === "caption"), "a court paper without a caption");
  say(!sheet.blocks.some((b) => ["sign", "witness", "notary"].includes(b.k)) && t.kind !== "form" && t.kind !== "record", "nobody signs it");
  say(!sheet.blocks.some((b) => b.k === "note"), "no notes in the margin");
  return [...new Set(out)];
}

describe("the template library", () => {
  it("has no two templates at one address, and every shelf has some", () => {
    const slugs = TEMPLATES.map((t) => t.slug);
    expect(slugs.filter((s, i) => slugs.indexOf(s) !== i)).toEqual([]);
    expect(SHELVES.filter((s) => !s.groups.length || s.groups.some((g) => !g.texts.length))).toEqual([]);
    expect(SHELVES.filter((s) => titleParts(s.title).filter((p) => p.italic).length !== 1)).toEqual([]);
    // Each shelf's page opens with questions its own templates answer.
    for (const s of SHELVES) expect(s.asks.filter(([slug, n]) => findTemplate(slug)?.shelf !== s || !findTemplate(slug)?.questions[n]), s.slug).toEqual([]);
  });

  it.each(TEMPLATES.map((t) => [t.slug, t] as const))("%s can be filled in, whatever is chosen", (_, t) => {
    const wrong = wrongWith(t);
    expect(wrong, wrong.join("\n")).toEqual([]);
  });
});
