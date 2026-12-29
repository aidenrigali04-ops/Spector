import {
  levelLabel,
  numberDocument,
  numberingLevel,
  NUMBERING_SCHEMES,
  type DocJSON,
  type NumberFormat,
  type NumberingScheme,
} from "@spector/core/docs";

/*
 * Lists copied from Word. Word puts a list on the clipboard as plain paragraphs, each with its number or bullet typed
 * at its start (in a span marked `mso-list:Ignore`) and its place in the list in its style: `mso-list:l0 level2 lfo1`
 * is the list, the level and which count of it. This makes them lists again before the editor reads the paste, so they
 * renumber as any list does.
 *
 * A numbered list is made only when Docs numbers it as Word did: every number is worked out and compared, brackets and
 * points aside ("1)" may become "1."). A lawyer's "2(a)" elsewhere in the text has to stay right, so a list that would
 * come out with other letters or figures ("Article I", "1.01") keeps its numbers as typed text.
 */

const FORMATS: Record<string, NumberFormat> = {
  "alpha-lower": "lower-alpha",
  "alpha-upper": "upper-alpha",
  "roman-lower": "lower-roman",
  "roman-upper": "upper-roman",
};

/** A list's level as Word's stylesheet on the clipboard defines it. */
interface LevelDefinition {
  bullet: boolean;
  /** Null for a way of numbering Docs doesn't have. */
  format: NumberFormat | null;
  /** What's printed, with %1 to %9 for the levels' numbers: "%1.%2". */
  text: string;
}

interface Item {
  paragraph: HTMLElement;
  /** The span with the typed number, or bullet. */
  mark: HTMLElement;
  label: string;
  list: string;
  /** Which count of the list: the paragraphs with the same one number on from each other. */
  count: string;
  level: number;
  bullet: boolean;
}

interface List {
  bullet: boolean;
  level: number;
  items: { item: Item; lists: List[] }[];
}

/** What's put on a list of its own: how it numbers, and where it starts. */
interface Numbers {
  scheme: NumberingScheme;
  start: number | null;
  continues: boolean;
}

const styleOf = (el: Element) => el.getAttribute("style") ?? "";

function definitionsIn(body: Document): Map<string, LevelDefinition> {
  const found = new Map<string, LevelDefinition>();
  for (const sheet of body.querySelectorAll("style"))
    for (const [, list, level, rules] of (sheet.textContent ?? "").matchAll(
      /@list\s+(l\d+):level(\d)\s*(?:lfo\d+\s*)?\{([^}]*)\}/g,
    )) {
      const rule = (name: string) => new RegExp(`mso-level-${name}:\\s*([^;]+)`).exec(rules!)?.[1]?.trim();
      const format = rule("number-format");
      const key = `${list} ${level}`;
      if (found.has(key)) continue;
      found.set(key, {
        bullet: format === "bullet" || format === "image",
        format: format === undefined ? "decimal" : (FORMATS[format] ?? null),
        text: (rule("text") ?? `%${level}.`).replace(/["\\]/g, ""),
      });
    }
  return found;
}

/** A bullet's letter in a font of signs ("o" in Courier New is a circle), where the stylesheet doesn't say. */
const SIGNS = /font-family:\s*["']?(symbol|wingdings|webdings|courier new)/i;

function itemOf(el: Element, definitions: Map<string, LevelDefinition>): Item | null {
  if (el.tagName !== "P") return null;
  const place = /mso-list:\s*(l\d+)\s+level(\d)\s+(lfo\d+)/i.exec(styleOf(el));
  const mark = [...el.querySelectorAll("span")].find((s) => /mso-list:\s*ignore/i.test(styleOf(s)));
  if (!place || !mark) return null;
  const [, list, level, count] = place as unknown as [string, string, string, string];
  const label = (mark.textContent ?? "").replace(/[\s\u00a0]+/g, " ").trim();
  const signs = [mark, ...ancestors(mark, el)].some((s) => SIGNS.test(styleOf(s)));
  const known = definitions.get(`${list} ${level}`);
  return {
    paragraph: el as HTMLElement,
    mark,
    label,
    list,
    count,
    level: Number(level),
    bullet: known?.bullet ?? (!/[\p{L}\p{N}]/u.test(label) || (label.length === 1 && signs)),
  };
}

function ancestors(el: Element, until: Element): Element[] {
  const found: Element[] = [];
  for (let up = el.parentElement; up && up !== until; up = up.parentElement) found.push(up);
  return found;
}

/** The paragraphs of a list with nothing but space between them, as the lists they make: usually one. */
function nest(items: Item[]): List[] {
  const roots: List[] = [];
  const open: List[] = [];
  for (const item of items) {
    while (open.length && open[open.length - 1]!.level > item.level) open.pop();
    if (open.length && open[open.length - 1]!.level === item.level && open[open.length - 1]!.bullet !== item.bullet)
      open.pop();
    let list = open[open.length - 1];
    if (!list || list.level < item.level) {
      const next: List = { bullet: item.bullet, level: item.level, items: [] };
      if (list) list.items[list.items.length - 1]!.lists.push(next);
      else roots.push(next);
      open.push(next);
      list = next;
    }
    list.items.push({ item, lists: [] });
  }
  return roots;
}

const itemsOf = (list: List): Item[] => list.items.flatMap(({ item, lists }) => [item, ...lists.flatMap(itemsOf)]);

/** The list as the document has it, without its text: what its numbers are worked out from. */
function asDocument(list: List, numbers: Numbers | null, nodes: Map<DocJSON, Item>, nested = false): DocJSON {
  return {
    type: list.bullet ? "bulletList" : "orderedList",
    attrs: list.bullet || nested || !numbers ? {} : { ...numbers },
    content: list.items.map(({ item, lists }) => {
      const node: DocJSON = {
        type: "listItem",
        content: [
          { type: "paragraph" },
          // Under a bullet, a numbered list is one of its own: it says its scheme itself.
          ...lists.map((l) =>
            asDocument(l, list.bullet && numbers ? { ...numbers, start: null, continues: false } : numbers, nodes, !list.bullet),
          ),
        ],
      };
      nodes.set(node, item);
      return node;
    }),
  };
}

/** A number without the brackets around it and the point after it, to compare. Any other sign in it is part of it ("1-1", "§ 1"). */
const bare = (label: string) => label.replace(/^[([]+/, "").replace(/[)\].]+$/, "").trim();

/** The number a list's first label starts it at, in the scheme's first level; null when it isn't one. */
function startOf(label: string, scheme: NumberingScheme): number | null {
  const wanted = bare(label);
  if (/^\d+$/.test(wanted)) return numberingLevel(scheme, 1).format === "decimal" ? Number(wanted) : null;
  for (let n = 1; n <= 200; n++) if (bare(levelLabel(scheme, [n])) === wanted) return n;
  return null;
}

/** How much a scheme's first three levels are like the list's in Word: which one, where its labels alone don't say. */
function likeness(scheme: NumberingScheme, list: List, definitions: Map<string, LevelDefinition>): number {
  const name = list.items[0]!.item.list;
  let score = 0;
  for (let i = 0; i < 3; i++) {
    const word = definitions.get(`${name} ${list.level + i}`);
    if (!word) continue;
    const ours = numberingLevel(scheme, i + 1);
    if (word.format === ours.format) score += 2;
    if ((word.text.match(/%\d/g)?.length ?? 0) > 1 === ours.chain) score += 1;
    if ((/^\(%\d\)$/.test(word.text) ? "parens" : word.text.endsWith(".") ? "dot" : "none") === ours.wrap) score += 1;
  }
  return score;
}

/** The numbered lists made so far where a list is, for one that numbers on, and the counts they had. */
interface Before {
  made: DocJSON[];
  counts: Set<string>;
}

/** How to number a list so that every number is the one Word printed; null when Docs can't. */
function numbersFor(
  list: List,
  before: Before,
  definitions: Map<string, LevelDefinition>,
  headings: NumberingScheme | null,
): Numbers | null {
  const first = list.items[0]!.item;
  // "C." is a letter where Word counts in letters, never a hundred.
  const told = definitions.get(`${first.list} ${list.level}`)?.format;
  let best: { numbers: Numbers; score: number } | null = null;
  for (const { id: scheme } of NUMBERING_SCHEMES) {
    // A list in the headings' own scheme would number on from the heading above it (1.1, 1.2).
    if (scheme === headings && !list.bullet) continue;
    const other = told !== undefined && told !== numberingLevel(scheme, 1).format;
    const start = list.bullet ? 1 : other ? null : startOf(first.label, scheme);
    const ways: Numbers[] = [
      ...(!list.bullet && before.counts.has(first.count) ? [{ scheme, start: null, continues: true }] : []),
      ...(start === null ? [] : [{ scheme, start: start === 1 ? null : start, continues: false }]),
    ];
    for (const [i, numbers] of ways.entries()) {
      const nodes = new Map<DocJSON, Item>();
      const made = asDocument(list, numbers, nodes);
      const labels = numberDocument({ type: "doc", content: [...before.made, made] }).filter((b) => nodes.has(b.at));
      if (labels.some(({ at, label }) => bare(label) !== bare(nodes.get(at)!.label))) continue;
      const exact = labels.filter(({ at, label }) => label === nodes.get(at)!.label).length;
      const score = exact * 1000 + likeness(scheme, list, definitions) * 10 - i;
      if (!best || score > best.score) best = { numbers, score };
    }
  }
  return best?.numbers ?? null;
}

/** On a paragraph that's in a list now. The editor drops it as it reads the paste. */
const IN_LIST = "data-word-list";
/** After Word's own stylesheet, whose rules for a list's paragraphs set them in: the editor applies the rules in order. */
const NO_INDENTS = `<style>p[${IN_LIST}]{margin-left:0in;text-indent:0in}</style>`;

/** Takes the typed number or bullet out of its paragraph, with whatever held nothing else. */
function takeMark({ paragraph, mark }: Item) {
  let gone: Element = mark;
  for (const up of ancestors(mark, paragraph)) {
    if ((up.textContent ?? "") !== (mark.textContent ?? "")) break;
    gone = up;
  }
  gone.remove();
  // The list's own indents place the text now, whatever its style in Word says (NO_INDENTS).
  for (const name of ["margin", "margin-left", "text-indent"]) paragraph.style.removeProperty(name);
  paragraph.setAttribute(IN_LIST, "");
}

function asElement(list: List, numbers: Numbers | null, html: Document, nested = false): HTMLElement {
  const el = html.createElement(list.bullet ? "ul" : "ol");
  if (!list.bullet && !nested && numbers) {
    if (numbers.scheme !== "decimal") el.setAttribute("data-scheme", numbers.scheme);
    if (numbers.start !== null) el.setAttribute("start", String(numbers.start));
    if (numbers.continues) el.setAttribute("data-continues", "true");
  }
  for (const { item, lists } of list.items) {
    const li = html.createElement("li");
    takeMark(item);
    li.append(
      item.paragraph,
      ...lists.map((l) =>
        asElement(l, list.bullet && numbers ? { ...numbers, start: null, continues: false } : numbers, html, !list.bullet),
      ),
    );
    el.append(li);
  }
  return el;
}

/** The element after this one with nothing but space and comments between. */
function nextTo(el: Element): Element | null {
  for (let next = el.nextSibling; next; next = next.nextSibling) {
    if (next.nodeType === Node.ELEMENT_NODE) return next as Element;
    if (next.nodeType === Node.TEXT_NODE && next.textContent!.trim()) return null;
  }
  return null;
}

/**
 * HTML from the clipboard with Word's lists as lists, and Word's stylesheet with it: the editor reads the text's
 * formatting from there too. Anything that didn't come from Word, or has no list in it, is given back as it is.
 * `headings`: how the document it goes into numbers its headings.
 */
export function listsFromWord(html: string, headings: NumberingScheme | null = null): string {
  if (!/mso-list:\s*l\d/i.test(html)) return html;
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const definitions = definitionsIn(parsed);
  const seen = new Set<Element>();
  // A table's cell numbers from its own start, and what's in it counts for nothing outside it (numberDocument).
  const places = new Map<Element | null, Before>();
  let changed = false;
  for (const paragraph of parsed.body.querySelectorAll("p")) {
    if (seen.has(paragraph)) continue;
    const items: Item[] = [];
    for (let el: Element | null = paragraph; el; el = nextTo(el)) {
      const item = itemOf(el, definitions);
      if (!item) break;
      seen.add(el);
      items.push(item);
    }
    if (!items.length) continue;
    changed = true;
    const cell = paragraph.closest("td, th");
    const before = places.get(cell) ?? { made: [], counts: new Set<string>() };
    places.set(cell, before);
    for (const list of nest(items)) {
      const all = itemsOf(list);
      const numbers = numbersFor(list, before, definitions, headings);
      if (!numbers) {
        // Its numbers stay typed, a space after each in place of Word's row of them.
        for (const { mark, label } of all) mark.textContent = `${label} `;
        continue;
      }
      before.made.push(asDocument(list, numbers, new Map()));
      if (!list.bullet) before.counts.add(list.items[0]!.item.count);
      const place = parsed.createElement("div");
      list.items[0]!.item.paragraph.before(place);
      place.replaceWith(asElement(list, numbers, parsed));
    }
  }
  if (!changed) return html;
  const styles = [...parsed.head.querySelectorAll("style")].map((s) => s.outerHTML).join("");
  return `${styles}${NO_INDENTS}${parsed.body.innerHTML}`;
}
