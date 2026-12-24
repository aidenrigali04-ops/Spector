/*
 * How a legal template is written down (library/), and how it reads once someone has filled it in. The page, the Word
 * file, the printed copy and the draft carried into Spector all come from resolve(), so they can't disagree.
 *
 * A template is one text in three parts, split by lines of "---": what it is, its blanks, and its words.
 *
 * Blanks, one a line, under the "@ Heading" they're asked beneath:
 *   buyer: Buyer | Dana Whitfield                     a blank, with the example that fills it
 *   start: Start date | 2027-01-15 | date | hint      date, money, number, long, or lines (one item a line, \n between)
 *   years? How long | *two: Two years | five: Five    a choice; * marks the one it starts on. Without "value:" the
 *                                                     choice's own words are its value
 * Words, one block a line:
 *   # title   ## numbered heading {#key}   ### plain heading   === attachment {#key}
 *   a) b) c) lettered   i) roman   1) numbered straight through   - bullet   [] box to tick   | cell | cell   || head | head
 *   ^ centered   >> to the right   > a note for the margin, about the part it's in   everything else is a paragraph
 *   +sign role | name | by   +witness 2   +notary {name}   +oath {name} (a notary, for something sworn to)
 *   +caption Title   +name puts in a clause from clauses.ts, +name one | two with examples of its own for its blanks
 *   A caption needs the blanks court and case_no, with plaintiff and defendant, or matter ("In the matter of …").
 *   [years=five] in front of a block keeps it only for that choice; in front of a heading, everything under it.
 * Inside a line: {buyer} the blank (or the choice's words), {^buyer} the same with a capital, to open a sentence,
 * {#key} that part's number, {years=five:words},
 * {years!=five:words}, {unit?:words once the blank is filled}, **bold**, __italic__, // for a new line, and ____ (three
 * or more) for a gap to fill in by hand. Words that come and go bring their own space: "by mail{fax=yes: and by fax}."
 */

export type BlankType = "text" | "long" | "date" | "money" | "number" | "lines";
export interface Blank {
  kind: "blank";
  id: string;
  label: string;
  example: string;
  type: BlankType;
  hint?: string;
  group: string;
}
export interface Choice {
  kind: "choice";
  id: string;
  label: string;
  options: { value: string; label: string }[];
  /** The option it starts on. */
  standard: string;
  group: string;
}
export type Field = Blank | Choice;

export type DocumentKind = "contract" | "letter" | "court" | "form" | "will" | "record";
const KINDS: DocumentKind[] = ["contract", "letter", "court", "form", "will", "record"];

/** What a template is, from the first part of its text. */
export interface Head {
  slug: string;
  /** Its full name; *stars* mark the words the page sets in italics. */
  title: string;
  /** The short name lists use. */
  name: string;
  also: string[];
  /** What it's for, in a line. */
  use: string;
  kind: DocumentKind;
  /** The kind of lawyer who reads one, by the find pages' slug. */
  area: string;
  when: string[];
  not: string[];
  sign: string;
  states: { state: string; note: string }[];
  law: { about: string; cite: string; url: string }[];
  questions: { q: string; a: string }[];
  /** Templates that go with it, by slug. */
  with: string[];
}

/** What the page needs to fill one in and draw it. */
export interface Sheet {
  title: string;
  kind: DocumentKind;
  fields: Field[];
  blocks: Block[];
}

interface Cond {
  id: string;
  /** The choices it holds for; null: once the blank is filled. */
  is: string[] | null;
  not: boolean;
}
type Node = { text: string } | { gap: number } | { blank: string; opens?: true } | { ref: string } | { bold: Node[] } | { italic: Node[] } | { when: Cond; nodes: Node[] } | { line: true };
export type BlockKind = "title" | "heading" | "plain" | "part" | "para" | "letter" | "roman" | "number" | "bullet" | "box" | "row" | "head" | "center" | "right" | "note" | "sign" | "witness" | "notary" | "caption";
export interface Block {
  k: BlockKind;
  nodes: Node[];
  cells?: Node[][];
  when: Cond[];
  key?: string;
  /** Who signs here (Spector's signature fields go by it), and whether they sign for a company. */
  role?: string;
  forCompany?: boolean;
  count?: number;
  /** A notary takes an oath here, rather than only seeing someone sign. */
  sworn?: boolean;
}

/** Straight quotes as typed, set as they're printed. */
export function smart(s: string): string {
  return s
    .replace(/"/g, (_, i: number) => {
      // An example's line break is typed as \n.
      const before = s.slice(Math.max(0, i - 2), i) === "\\n" ? " " : s[i - 1];
      const after = s[i + 1];
      if (after === undefined || /[\s.,;:!?)\]]/.test(after)) return "”";
      // Right after a condition closes, a quote before a word starts one: `{x?: …. }"My children" means`.
      return before === undefined || /[\s([{*_/—]/.test(before) || (before === "}" && /[\p{L}\d]/u.test(after)) ? "“" : "”";
    })
    .replace(/'/g, "’");
}

const ID = "[a-z][a-z0-9_]*";
const CONDITION = new RegExp(`^(${ID})(!?=)([a-z0-9_, -]+):`);
const FILLED = new RegExp(`^(${ID})\\?:`);

function inline(text: string): Node[] {
  const out: Node[] = [];
  let plain = "";
  const flush = () => {
    if (plain) out.push({ text: plain });
    plain = "";
  };
  for (let i = 0; i < text.length; ) {
    const two = text.slice(i, i + 2);
    const gap = /^_{3,}/.exec(text.slice(i));
    if (gap) {
      flush();
      out.push({ gap: gap[0].length });
      i += gap[0].length;
    } else if (two === "**" || two === "__") {
      const end = text.indexOf(two, i + 2);
      if (end < 0) throw new Error(`"${two}" never closes: ${text}`);
      flush();
      const nodes = inline(text.slice(i + 2, end));
      out.push(two === "**" ? { bold: nodes } : { italic: nodes });
      i = end + 2;
    } else if (two === "//" && text[i - 1] === " " && text[i + 2] === " ") {
      plain = plain.replace(/ $/, "");
      flush();
      out.push({ line: true });
      i += 3;
    } else if (text[i] === "{") {
      let depth = 1;
      let end = i + 1;
      for (; end < text.length && depth > 0; end += 1) depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
      if (depth > 0) throw new Error(`"{" never closes: ${text}`);
      flush();
      const inner = text.slice(i + 1, end - 1);
      const on = CONDITION.exec(inner);
      const filled = FILLED.exec(inner);
      if (inner.startsWith("#")) out.push({ ref: inner.slice(1) });
      else if (on) out.push({ when: { id: on[1]!, is: on[3]!.split(",").map((v) => v.trim()), not: on[2] === "!=" }, nodes: inline(inner.slice(on[0].length)) });
      else if (filled) out.push({ when: { id: filled[1]!, is: null, not: false }, nodes: inline(inner.slice(filled[0].length)) });
      else if (new RegExp(`^\\^?${ID}$`).test(inner)) out.push(inner.startsWith("^") ? { blank: inner.slice(1), opens: true } : { blank: inner });
      else throw new Error(`Not a blank or a condition: {${inner}}`);
      i = end;
    } else {
      plain += text[i];
      i += 1;
    }
  }
  flush();
  return out;
}

const MARKS: [RegExp, BlockKind][] = [
  [/^#\s+/, "title"],
  [/^##\s+/, "heading"],
  [/^###\s+/, "plain"],
  [/^===\s+/, "part"],
  [/^i\)\s+/, "roman"],
  [/^[a-z]\)\s+/, "letter"],
  [/^\d+\)\s+/, "number"],
  [/^-\s+/, "bullet"],
  [/^\[\]\s+/, "box"],
  [/^\^\s+/, "center"],
  [/^>>\s+/, "right"],
  [/^>\s+/, "note"],
];

function block(raw: string): Block {
  let line = smart(raw.trim());
  const when: Cond[] = [];
  for (let m; (m = /^\[([a-z][a-z0-9_]*)(!?=|\?)([a-z0-9_, -]*)\]\s*/.exec(line)); ) {
    when.push(m[2] === "?" ? { id: m[1]!, is: null, not: false } : { id: m[1]!, is: m[3]!.split(",").map((v) => v.trim()), not: m[2] === "!=" });
    line = line.slice(m[0].length);
  }
  if (line.startsWith("|")) {
    const head = line.startsWith("||");
    const cells = line.replace(/^\|\|?/, "").replace(/\|$/, "").split("|").map((c) => inline(c.trim()));
    return { k: head ? "head" : "row", nodes: [], cells, when };
  }
  if (line.startsWith("+")) {
    const [, name, rest] = /^\+([a-z-]+)\s*(.*)$/.exec(line) ?? [];
    if (name === "sign") {
      const [role, who, by] = rest!.split("|").map((x) => x.trim());
      return { k: "sign", nodes: inline(who ?? ""), when, role, forCompany: by === "by" };
    }
    if (name === "witness") return { k: "witness", nodes: [], when, count: Number(rest) || 2 };
    if (name === "notary" || name === "caption") return { k: name, nodes: inline(rest!), when };
    if (name === "oath") return { k: "notary", nodes: inline(rest!), when, sworn: true };
    throw new Error(`No clause called +${name}`);
  }
  for (const [mark, k] of MARKS) {
    if (!mark.test(line)) continue;
    let text = line.replace(mark, "");
    const key = k === "heading" || k === "part" ? /\s*\{#([a-z0-9-]+)\}$/.exec(text) : null;
    if (key) text = text.slice(0, key.index);
    return { k, nodes: inline(text), when, ...(key ? { key: key[1] } : {}) };
  }
  return { k: "para", nodes: inline(line), when };
}

function fieldsFrom(text: string): Field[] {
  const out: Field[] = [];
  let group = "";
  for (const raw of text.split("\n")) {
    const line = smart(raw.trim());
    if (!line) continue;
    if (line.startsWith("@")) {
      group = line.slice(1).trim();
      continue;
    }
    const choice = new RegExp(`^(${ID})\\?\\s+([^|]+)\\|(.+)$`).exec(line);
    if (choice) {
      let standard = "";
      const options = choice[3]!.split("|").map((o) => {
        let t = o.trim();
        const first = t.startsWith("*");
        if (first) t = t.slice(1);
        const named = /^([a-z0-9_-]+):\s+(.+)$/.exec(t);
        const option = named ? { value: named[1]!, label: named[2]! } : { value: t, label: t };
        if (first) standard = option.value;
        return option;
      });
      out.push({ kind: "choice", id: choice[1]!, label: choice[2]!.trim(), options, standard: standard || options[0]!.value, group });
      continue;
    }
    const blank = new RegExp(`^(${ID}):\\s+(.+)$`).exec(line);
    if (!blank) throw new Error(`Not a blank: ${line}`);
    const [label, example = "", type = "text", hint] = blank[2]!.split("|").map((x) => x.trim());
    out.push({ kind: "blank", id: blank[1]!, label: label!, example: example.replaceAll("\\n", "\n"), type: (type || "text") as BlankType, ...(hint ? { hint } : {}), group });
  }
  return out;
}

const SPLIT = /^---$/m;

/** The three parts of a template's text. */
export function parts(source: string): [head: string, fields: string, words: string] {
  const found = source.split(SPLIT).map((p) => p.trim());
  if (found.length !== 3) throw new Error(`A template has three parts; this has ${found.length}: ${source.slice(0, 60)}`);
  return found as [string, string, string];
}

/** What it is, from its first part. */
export function head(source: string): Head {
  const got = new Map<string, string[]>();
  for (const raw of parts(source)[0].split("\n")) {
    const m = /^([a-z]+):\s+(.+)$/.exec(raw.trim());
    if (!m) {
      if (raw.trim()) throw new Error(`Not a line of a template's head: ${raw}`);
      continue;
    }
    got.set(m[1]!, [...(got.get(m[1]!) ?? []), smart(m[2]!)]);
  }
  const one = (key: string) => {
    const v = got.get(key);
    if (!v) throw new Error(`${got.get("slug")?.[0] ?? "A template"} says no "${key}"`);
    return v[0]!;
  };
  const list = (key: string) => (got.get(key)?.[0] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const split = (key: string) => (got.get(key) ?? []).map((x) => x.split("|").map((y) => y.trim()));
  const kind = one("kind") as DocumentKind;
  if (!KINDS.includes(kind)) throw new Error(`No kind of document called ${kind}`);
  const title = one("title");
  return {
    slug: one("slug"),
    title,
    name: got.get("name")?.[0] ?? title.replaceAll("*", ""),
    also: list("also"),
    use: one("use"),
    kind,
    area: one("area"),
    when: got.get("when") ?? [],
    not: got.get("not") ?? [],
    sign: one("sign"),
    states: split("state").map(([state, note]) => ({ state: state!, note: note ?? "" })),
    law: split("law").map(([about, cite, url]) => ({ about: about!, cite: cite ?? "", url: url ?? "" })),
    questions: split("q").map(([q, a]) => ({ q: q!, a: a ?? "" })),
    with: list("with"),
  };
}

/** Its blanks and its words, ready to fill in. `clauses` puts in what a "+name" line stands for. */
export function sheet(title: string, kind: DocumentKind, fields: string, words: string): Sheet {
  return { title, kind, fields: fieldsFrom(fields), blocks: words.split("\n").filter((l) => l.trim()).map(block) };
}

const OWN = /^\+(sign|witness|notary|oath|caption)\b/;

/**
 * The blanks and words with each "+name" line replaced by that clause. A clause brings the blanks it needs, unless the
 * template already asks for them in its own words.
 */
export function withClauses(source: string, clauses: Record<string, string>): { fields: string; words: string } {
  const [, ownFields, ownWords] = parts(source);
  let fields = ownFields;
  const has = (line: string) => {
    const id = new RegExp(`^(${ID})[?:]`).exec(line)?.[1];
    return id ? new RegExp(`^${id}[?:]`, "m").test(fields) : false;
  };
  const words = ownWords
    .split("\n")
    .flatMap((line) => {
      const m = /^(\[[^\]]+\]\s*)?\+([a-z-]+)(?:\s+(.+))?$/.exec(line.trim());
      if (!m || OWN.test(line.trim().replace(/^\[[^\]]+\]\s*/, ""))) return [line];
      const clause = clauses[m[2]!];
      if (!clause) throw new Error(`No clause called +${m[2]}`);
      const [asks, says] = clause.includes("\n---\n") ? clause.split(/\n---\n/) : ["", clause];
      const examples = m[3]?.split("|").map((x) => x.trim()) ?? [];
      const wanted = asks!
        .trim()
        .split("\n")
        .map((l) => (new RegExp(`^${ID}: `).test(l) && examples.length ? l.replace(/\|[^|]*/, `| ${examples.shift()} `).trim() : l))
        .filter((l) => l.trim() && (l.startsWith("@") || !has(l.trim())));
      if (wanted.some((l) => !l.startsWith("@"))) fields += `\n${wanted.join("\n")}`;
      const lines = says!.trim().split("\n");
      // A choice in front of the clause holds for all of it: its heading carries that, or each line does.
      return m[1] ? lines.map((l) => (/^##\s/.test(l) || !/^##\s/.test(lines[0]!) ? `${m[1]}${l}` : l)) : lines;
    })
    .join("\n");
  return { fields, words };
}

/* ---------- Filled in ---------- */

export type Values = Record<string, string>;

export interface Run {
  text: string;
  bold?: true;
  italic?: true;
  /** The blank (or choice) these words come from. */
  from?: string;
  /** Not filled in yet: the words are the blank's name. */
  empty?: true;
  /** A new line starts here. */
  line?: true;
  /** A gap to write in by hand. */
  gap?: true;
}
export interface Line {
  k: Exclude<BlockKind, "note">;
  /** Its number: "1.", "(a)", "(ii)", "Attachment A". */
  label?: string;
  runs: Run[];
  cells?: Run[][];
  role?: string;
  forCompany?: boolean;
  count?: number;
  sworn?: boolean;
  /** The end of a letter or a court paper, which says its date elsewhere: a line to sign on, with the name under it. */
  ending?: true;
  /** Belongs to the lettered point above it, and stands in under it. */
  under?: true;
  /** The choices that decide whether it's here. */
  by?: string[];
}
/** A part of the document with the notes about it: what's under a heading, up to the first note. */
export interface Piece {
  key: string;
  lines: Line[];
  notes: Run[][];
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A blank's value as the document says it. */
export function said(field: Field, value: string): string {
  const v = value.trim();
  if (field.kind === "choice") return field.options.find((o) => o.value === v)?.label ?? v;
  if (field.type === "date") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return m ? `${MONTHS[Number(m[2]) - 1] ?? ""} ${Number(m[3])}, ${m[1]}` : v;
  }
  if (field.type === "money") {
    const n = Number(v.replace(/[$,\s]/g, ""));
    return v && Number.isFinite(n) ? `$${n.toLocaleString("en-US", Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : v;
  }
  if (field.type === "number") {
    const n = Number(v.replace(/[,\s]/g, ""));
    return v && Number.isFinite(n) && Math.abs(n) >= 1000 ? n.toLocaleString("en-US") : v;
  }
  return v;
}

const letters = (n: number): string => (n > 26 ? letters(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(97 + ((n - 1) % 26));
const roman = (n: number): string => {
  const steps: [number, string][] = [[10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let out = "";
  for (const [size, mark] of steps) for (; n >= size; n -= size) out += mark;
  return out;
};

/** Headings carry numbers in contracts and wills; letters, forms and court papers number their own paragraphs. */
const NUMBERED: Record<DocumentKind, boolean> = { contract: true, will: true, record: true, letter: false, court: false, form: false };

/** The document as it reads with these answers: every part, its numbers worked out, and the notes beside it. */
export function resolve(sheet: Sheet, values: Values): Piece[] {
  const fields = new Map(sheet.fields.map((f) => [f.id, f]));
  const value = (id: string) => {
    const f = fields.get(id);
    return f?.kind === "choice" ? values[id] || f.standard : (values[id] ?? "").trim();
  };
  const holds = (c: Cond) => (c.is === null ? value(c.id) !== "" : c.is.includes(value(c.id)) !== c.not);

  // Which blocks are in, with the condition of a heading or an attachment carried over what's under it. A blank that
  // holds a list, alone on a numbered line or a bullet, makes one of each item. Alone in a paragraph it's an address.
  const inside: (Block & { item?: string })[] = [];
  let partConds: Cond[] = [];
  let headConds: Cond[] = [];
  for (const b of sheet.blocks) {
    if (b.k === "part") [partConds, headConds] = [b.when, []];
    if (b.k === "heading" || b.k === "title") headConds = b.when;
    // Whoever signs, signs the whole document: a last section that comes and goes never takes the signatures with it.
    const above = ["sign", "witness", "notary"].includes(b.k) ? partConds : [...partConds, ...headConds];
    const conds = b.k === "part" ? b.when : [...above, ...(b.k === "heading" || b.k === "title" ? [] : b.when)];
    if (!conds.every(holds)) continue;
    const kept = conds.length === b.when.length ? b : { ...b, when: conds };
    const only = b.nodes.length === 1 && "blank" in b.nodes[0]! ? fields.get(b.nodes[0].blank) : undefined;
    const list = only?.kind === "blank" && only.type === "lines" && !["para", "center", "right"].includes(b.k) ? value(only.id).split("\n").map((x) => x.trim()).filter(Boolean) : [];
    if (list.length) inside.push(...list.map((item) => ({ ...kept, item })));
    else inside.push(kept);
  }

  // Numbers first, since a line can point to a part further down.
  const numbers = new Map<string, string>();
  const labels = new Map<Block, string>();
  let heading = 0;
  let part = 0;
  let letter = 0;
  let small = 0;
  let paragraph = 0;
  const under = new Set<Block>();
  for (const b of inside) {
    if (b.k === "part") {
      part += 1;
      heading = 0;
      paragraph = 0;
      labels.set(b, `Attachment ${letters(part).toUpperCase()}`);
    }
    if (b.k === "heading" && NUMBERED[sheet.kind]) labels.set(b, `${(heading += 1)}.`);
    if (b.k === "number") labels.set(b, `${(paragraph += 1)}.`);
    if (b.k === "letter") labels.set(b, `(${letters((letter += 1))})`);
    if (b.k === "roman") labels.set(b, `(${roman((small += 1))})`);
    if (b.k !== "roman" && b.k !== "note") small = 0;
    // A table, a list or a note between two lettered points doesn't start the letters again.
    if (!["letter", "roman", "note", "bullet", "row", "head"].includes(b.k)) letter = 0;
    if (b.k === "bullet" && letter) under.add(b);
    if (b.key) numbers.set(b.key, b.k === "part" ? labels.get(b)! : `Section ${heading}`);
  }

  /** "Harbor Goods, Inc." at the end of a sentence has a period already. */
  const tidy = (rs: Run[]): Run[] => rs.map((r, i) => (r.text.startsWith(".") && !r.text.startsWith("..") && /[^.]\.$/.test(rs[i - 1]?.text ?? "") ? { ...r, text: r.text.slice(1) } : r));
  const runs = (nodes: Node[], marks: Pick<Run, "bold" | "italic"> = {}): Run[] => tidy(all(nodes, marks));
  const all = (nodes: Node[], marks: Pick<Run, "bold" | "italic">): Run[] =>
    nodes.flatMap((n): Run[] => {
      if ("text" in n) return [{ text: n.text, ...marks }];
      if ("gap" in n) return [{ text: "_".repeat(n.gap), gap: true }];
      if ("line" in n) return [{ text: "", line: true }];
      if ("bold" in n) return runs(n.bold, { ...marks, bold: true });
      if ("italic" in n) return runs(n.italic, { ...marks, italic: true });
      if ("ref" in n) return [{ text: numbers.get(n.ref) ?? "", ...marks }];
      if ("when" in n) return holds(n.when) ? runs(n.nodes, marks).map((r) => (r.from || n.when.is === null ? r : { ...r, from: n.when.id })) : [];
      const f = fields.get(n.blank);
      const v = value(n.blank);
      if (!f) return [];
      return v ? [{ text: n.opens ? said(f, v).replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : said(f, v), from: n.blank, ...marks }] : [{ text: f.label, from: n.blank, empty: true, ...marks }];
    });

  // Where a letter or a court paper has said its date already, whoever signs it isn't asked for one again.
  const says = (b: Block, words: RegExp) => b.k === "para" && b.nodes[0] !== undefined && "text" in b.nodes[0] && words.test(b.nodes[0].text);
  const isDate = (b: Block) => b.nodes.length === 1 && "blank" in b.nodes[0]! && (fields.get(b.nodes[0].blank) as Blank | undefined)?.type === "date";
  const endings = new Set(
    sheet.kind === "letter" && inside.slice(0, 5).some(isDate)
      ? inside.filter((b) => b.k === "sign").slice(0, 1)
      : sheet.kind === "court" && inside.some((b) => says(b, /^(Dated?:|Signed on|Executed on)/))
        ? inside.filter((b) => b.k === "sign")
        : [],
  );

  const out: Piece[] = [];
  for (const b of inside) {
    const last = out.at(-1);
    // What follows a note is another part, with room for a note of its own; a table or two signatures stay whole.
    const goesOn = last?.lines.at(-1)?.k === b.k && ["row", "sign"].includes(b.k);
    if (!last || ["heading", "plain", "part"].includes(b.k) || (last.notes.length && b.k !== "note" && !goesOn)) out.push({ key: b.key ?? `p${out.length}`, lines: [], notes: [] });
    const piece = out.at(-1)!;
    if (b.k === "note") {
      piece.notes.push(runs(b.nodes));
      continue;
    }
    const by = [...new Set(b.when.map((c) => c.id))];
    const said = runs(b.nodes);
    // A paragraph made only of words for other choices has nothing to say.
    if (b.k === "para" && !b.item && !said.some((r) => r.text || r.line)) continue;
    const line: Line = {
      k: b.k,
      ...(labels.has(b) ? { label: labels.get(b) } : {}),
      runs: said,
      ...(b.cells ? { cells: b.cells.map((c) => runs(c)) } : {}),
      ...(b.role ? { role: b.role, forCompany: b.forCompany } : {}),
      ...(b.count ? { count: b.count } : {}),
      ...(b.sworn ? { sworn: true } : {}),
      ...(endings.has(b) ? { ending: true } : {}),
      ...(under.has(b) ? { under: true } : {}),
      ...(by.length ? { by } : {}),
    };
    piece.lines.push(b.item ? { ...line, runs: [{ text: b.item, from: (b.nodes[0] as { blank: string }).blank }] } : line);
  }
  return out;
}

/** The blanks these choices leave out: the document has a place for each, but not while this is what's picked. */
export function idle(sheet: Sheet, values: Values): Set<string> {
  const printed = new Set<string>();
  const look = (nodes: Node[]) => {
    for (const n of nodes) {
      if ("blank" in n) printed.add(n.blank);
      for (const inner of ["bold", "italic", "nodes"] as const) if (inner in n) look((n as unknown as Record<string, Node[]>)[inner]!);
    }
  };
  for (const b of sheet.blocks) look([...b.nodes, ...(b.cells ?? []).flat()]);
  // As if every blank were filled in, so one that brings its own words with it still counts as asked for.
  const full = Object.fromEntries(sheet.fields.map((f) => [f.id, f.kind === "blank" ? f.example || "x" : (values[f.id] ?? "")]));
  for (const p of resolve(sheet, full)) for (const runs of [...p.notes, ...p.lines.flatMap((l) => [l.runs, ...(l.cells ?? [])])]) for (const r of runs) if (r.from) printed.delete(r.from);
  for (const f of sheet.fields) if (f.kind === "choice") printed.delete(f.id);
  return printed;
}

/** A template's name inside a sentence: "a mutual NDA", but "an LLC operating agreement", "an AI use policy". */
export const inSentence = (name: string) => (/^[A-Z][a-z’'-]*(?![A-Za-z(])/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name);

/** The words of some runs, as plain text. An unfilled blank is its name in brackets. */
export const plain = (runs: Run[]): string => runs.map((r) => (r.line ? "\n" : r.empty ? `[${r.text}]` : r.text)).join("");

/** Someone who signs without being named beforehand: their name is a line to write on too. */
export const nameless = (runs: Run[]): boolean => runs.length > 0 && runs.every((r) => r.gap || (!r.from && !r.text.trim()));

/** What a notary certifies: that someone signed, or that they swore it's true. */
export const ACKNOWLEDGED = "This record was acknowledged before me on";
export const SWORN = "Signed and sworn to (or affirmed) before me on";

/** Everything the document says, to count its words or copy it. */
export function wholeText(pieces: Piece[]): string {
  const rule = "______________________________";
  return pieces
    .flatMap((p) => p.lines)
    .map((l) => {
      const words = plain(l.runs);
      switch (l.k) {
        case "row":
        case "head":
          return (l.cells ?? []).map(plain).join("\t");
        case "sign":
          if (l.ending) return `${rule}\n${words}`;
          return `${nameless(l.runs) ? `${l.forCompany ? "Company" : "Name"}: ${rule}` : words}\n${l.forCompany ? `By: ${rule}\nName: ${rule}\nTitle: ${rule}` : rule}\nDate: ${rule}`;
        case "witness":
          return Array.from({ length: l.count ?? 2 }, (_, i) => `Witness ${i + 1}: ${rule}\nPrinted name: ${rule}\nAddress: ${rule}`).join("\n\n");
        case "notary":
          return `State of ${rule}\nCounty of ${rule}\n\n${l.sworn ? SWORN : ACKNOWLEDGED} ${rule} by ${words}.\n\n${rule}\nNotary public\nMy commission expires: ${rule}`;
        case "box":
          return `[ ] ${words}`;
        case "bullet":
          return `- ${words}`;
        case "title":
          return words.toUpperCase();
        default:
          return `${l.label ? `${l.label} ` : ""}${words}`;
      }
    })
    .join("\n\n");
}

/** How many pages it prints on: about 430 words to a page of 12-point type with inch margins. */
export function pageCount(pieces: Piece[]): number {
  return Math.max(1, Math.round(wholeText(pieces).split(/\s+/).length / 430 + 0.2));
}
