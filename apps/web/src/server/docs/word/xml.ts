/*
 * Just enough XML for the parts of a Word file (read-docx.ts): elements, attributes, text and the five named
 * entities plus character references. A document type (and so any entity it declares) is refused, so a file can't
 * expand itself or reach for anything outside it. Names keep their prefix ("w:p"); `local` drops it.
 */

export interface XmlElement {
  /** The name as written, with its prefix: "w:p". */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}
export type XmlNode = XmlElement | string;

export class XmlError extends Error {}

/** No part of a Word file Docs reads holds more elements than this. */
const MAX_ELEMENTS = 3_000_000;

/** What an element without attributes, or with nothing in it, has. A large file has a million, and they're all these. */
const NO_ATTRS: Record<string, string> = Object.freeze({});
const NO_CHILDREN = Object.freeze([]) as unknown as XmlNode[];

/** Most elements have one child, and an array that is pushed to is given room for seventeen. */
function put(parent: XmlElement, node: XmlNode) {
  if (parent.children === NO_CHILDREN) parent.children = [node];
  else parent.children.push(node);
}

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decode(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]{1,30});/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return NAMED[ref] ?? whole;
  });
}

/** The document's root element. Throws XmlError on what isn't XML, or on a document type. */
export function parseXml(text: string): XmlElement {
  const root: XmlElement = { name: "#root", attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  let at = 0;
  let count = 0;
  const n = text.length;
  while (at < n) {
    const lt = text.indexOf("<", at);
    if (lt < 0) {
      pushText(stack[stack.length - 1]!, text.slice(at));
      break;
    }
    if (lt > at) pushText(stack[stack.length - 1]!, text.slice(at, lt));
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      if (end < 0) throw new XmlError("An unclosed comment.");
      at = end + 3;
    } else if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt + 9);
      if (end < 0) throw new XmlError("An unclosed CDATA section.");
      put(stack[stack.length - 1]!, text.slice(lt + 9, end));
      at = end + 3;
    } else if (text.startsWith("<?", lt)) {
      const end = text.indexOf("?>", lt + 2);
      if (end < 0) throw new XmlError("An unclosed processing instruction.");
      at = end + 2;
    } else if (text.startsWith("<!", lt)) {
      throw new XmlError("A document type or declaration, which Word files don't have.");
    } else if (text[lt + 1] === "/") {
      const end = text.indexOf(">", lt + 2);
      if (end < 0) throw new XmlError("An unclosed end tag.");
      const name = text.slice(lt + 2, end).trim();
      const open = stack.pop();
      if (!open || open === root || open.name !== name) throw new XmlError(`An end tag that doesn't match: ${name}.`);
      at = end + 1;
    } else {
      const end = tagEnd(text, lt + 1);
      if (end < 0) throw new XmlError("An unclosed tag.");
      const selfClosing = text[end - 1] === "/";
      const inner = text.slice(lt + 1, selfClosing ? end - 1 : end);
      const space = inner.search(/[\s/]/);
      const name = space < 0 ? inner : inner.slice(0, space);
      if (!name) throw new XmlError("A tag without a name.");
      const attrs = space < 0 ? NO_ATTRS : {};
      if (space >= 0) readAttributes(inner, space, attrs);
      const el: XmlElement = { name, attrs, children: NO_CHILDREN };
      if (++count > MAX_ELEMENTS) throw new XmlError("Too many elements.");
      put(stack[stack.length - 1]!, el);
      if (!selfClosing) stack.push(el);
      at = end + 1;
    }
  }
  if (stack.length !== 1) throw new XmlError("Elements left open at the end.");
  const top = root.children.find((c): c is XmlElement => typeof c !== "string");
  if (!top) throw new XmlError("No element.");
  return top;
}

const SPACE = /\s/;

/**
 * A start tag's attributes, `name="value"` or `name='value'`, from `from` on. Anything else is skipped.
 * One pass, never going back: a tag that is one long word costs no more than its length.
 */
function readAttributes(inner: string, from: number, attrs: Record<string, string>): void {
  const n = inner.length;
  const skipSpace = (i: number) => {
    while (i < n && SPACE.test(inner[i]!)) i++;
    return i;
  };
  let i = from;
  while (i < n) {
    const c = inner[i]!;
    if (SPACE.test(c) || c === "/" || c === "=" || c === ">") {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !SPACE.test(inner[j]!) && inner[j] !== "=" && inner[j] !== "/" && inner[j] !== ">") j++;
    const name = inner.slice(i, j);
    let k = skipSpace(j);
    if (inner[k] !== "=") {
      i = j;
      continue;
    }
    k = skipSpace(k + 1);
    const quote = inner[k];
    if (quote !== '"' && quote !== "'") {
      i = k;
      continue;
    }
    const close = inner.indexOf(quote, k + 1);
    if (close < 0) return;
    // One with a name this long is never asked for, and thousands of such names are slow to tell apart.
    if (name.length < 1000) attrs[name] = decode(inner.slice(k + 1, close));
    i = close + 1;
  }
}

/** Where a start tag ends: its ">", past any ">" inside a quoted attribute. */
function tagEnd(text: string, from: number): number {
  let quote: string | null = null;
  for (let i = from; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === ">") return i;
  }
  return -1;
}

function pushText(parent: XmlElement, raw: string) {
  if (parent.name === "#root") return;
  put(parent, decode(raw));
}

/** A name without its prefix: "p" for "w:p". */
export const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** The element's child elements, all of them or those of one local name. */
export function kids(el: XmlElement | undefined, name?: string): XmlElement[] {
  if (!el) return [];
  const out: XmlElement[] = [];
  for (const c of el.children) if (typeof c !== "string" && (!name || local(c.name) === name)) out.push(c);
  return out;
}

/** The first child element of that local name. */
export function kid(el: XmlElement | undefined, name: string): XmlElement | undefined {
  if (!el) return undefined;
  for (const c of el.children) if (typeof c !== "string" && local(c.name) === name) return c;
  return undefined;
}

/** An attribute by its local name ("val" finds "w:val"). */
export function attr(el: XmlElement | undefined, name: string): string | undefined {
  if (!el) return undefined;
  if (name in el.attrs) return el.attrs[name];
  for (const key of Object.keys(el.attrs)) if (local(key) === name) return el.attrs[key];
  return undefined;
}

/** The element's text, all of it, in order. */
export function textOf(el: XmlElement): string {
  let out = "";
  for (const c of el.children) out += typeof c === "string" ? c : textOf(c);
  return out;
}

/** Every element of that local name under `el`, in document order. */
export function findAll(el: XmlElement, name: string, into: XmlElement[] = []): XmlElement[] {
  for (const c of el.children) {
    if (typeof c === "string") continue;
    if (local(c.name) === name) into.push(c);
    findAll(c, name, into);
  }
  return into;
}
