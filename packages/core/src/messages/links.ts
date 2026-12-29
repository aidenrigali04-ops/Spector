export type TextPart = { type: "text"; text: string } | { type: "link"; text: string; href: string };

const URL_RUN = /https?:\/\/[^\s<>"'`]+/giy;
const URL_START = new RegExp(URL_RUN.source, "gi");
const TRAILING = ".,!?;:*_~";

/** Trims what a sentence put after a link: punctuation, and a closing bracket the link didn't open. */
function trimLink(raw: string): string {
  let unopened = 0;
  for (const c of raw) unopened += c === ")" ? 1 : c === "(" ? -1 : 0;
  let end = raw.length;
  for (; end > 0; end--) {
    const c = raw[end - 1]!;
    if (TRAILING.includes(c)) continue;
    if (c !== ")" || unopened-- <= 0) break;
  }
  return raw.slice(0, end);
}

/** How long the link starting at `at` is; 0 when none starts there. Nothing inside a link is read as markup. */
export function linkLength(text: string, at: number): number {
  URL_RUN.lastIndex = at;
  const run = URL_RUN.exec(text);
  return run && isLink(trimLink(run[0])) ? trimLink(run[0]).length : 0;
}

const ADDRESS = /^https?:\/\/[^\s<>"'`]+/i;
const isLink = (s: string) => /^https?:\/\/[^/?#]+/i.test(s);

/** An address by itself, whole: http or https, and nothing in it that would end it in a sentence. */
export const isAddress = (s: string) => /^https?:\/\/[^\s<>"'`/?#][^\s<>"'`]*$/i.test(s);

/** How far a bracket looks for the end of its words, and then of their address. */
const WORDS_AT_MOST = 1_000;
const ADDRESS_AT_MOST = 4_000;

/** Whether every bracket in it opens and closes there. */
function balanced(s: string, open: string, close: string): boolean {
  let depth = 0;
  for (const c of s) {
    if (c === open) depth++;
    else if (c === close && --depth < 0) return false;
  }
  return depth === 0;
}

/**
 * Words that lead to an address, `[the markup](https://…)`, starting at `at`, with where they end; null when something
 * else is there. Each may hold brackets that open and close in it. Words with another address in them lead nowhere, so
 * what a link says is never one place while it opens another.
 */
export function linkedWords(text: string, at: number): { words: string; href: string; end: number } | null {
  if (text[at] !== "[") return null;
  const near = text.slice(at + 1, at + 1 + WORDS_AT_MOST);
  const mid = near.indexOf("](");
  const words = near.slice(0, mid);
  if (mid === -1 || !words.trim() || words.includes("\n") || !balanced(words, "[", "]")) return null;
  const from = at + 1 + mid + 2;
  const run = ADDRESS.exec(text.slice(from, from + ADDRESS_AT_MOST))?.[0] ?? "";
  let end = 0;
  for (let depth = 0; end < run.length; end++) {
    if (run[end] === "(") depth++;
    else if (run[end] === ")" && depth-- === 0) break;
  }
  const href = run.slice(0, end);
  if (end === run.length || !isAddress(href) || splitLinks(words).some((p) => p.type === "link" && p.href !== href)) return null;
  return { words, href, end: from + end + 1 };
}

/**
 * The markup for words that lead to an address, or the address alone without words of its own. "example.com/a" is
 * https. Null for what isn't an address, and for words that wouldn't read back: half a pair of brackets, or another address.
 */
export function linkMarkup(words: string, address: string): string | null {
  const typed = address.trim();
  const said = words.trim().replace(/\s*\n\s*/g, " ");
  const href = /^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^[^:/]+\.[^:/]+:\d/.test(typed) ? typed : `https://${typed}`;
  if (!isAddress(href) || (href !== typed && !/^[^/?#]+\.[^/?#.]/.test(typed))) return null;
  if (!said || said === typed || said === href) return href;
  const closed = balanced(href, "(", ")") ? href : href.replaceAll("(", "%28").replaceAll(")", "%29");
  const made = `[${said}](${closed})`;
  return linkedWords(made, 0)?.end === made.length ? made : null;
}

/**
 * The link in typed text that the selection is in: words and their address, or an address alone (without words). Null
 * when it isn't in one, or reaches past it.
 */
export function linkAt(text: string, start: number, end = start): { from: number; to: number; words: string; href: string } | null {
  const line = text.lastIndexOf("\n", start - 1) + 1;
  for (let i = line; i <= start && i < text.length; ) {
    const found = linkedWords(text, i);
    const length = found ? 0 : linkLength(text, i);
    const to = found ? found.end : i + length;
    if (to > i && start <= to && end <= to) return { from: i, to, words: found ? found.words : "", href: found ? found.href : text.slice(i, to) };
    i = to > i ? to : i + 1;
  }
  return null;
}

/**
 * Splits text into plain runs and http(s) links. A link keeps the parentheses it opens (`…/courses_(ny-nj)`) and
 * leaves the punctuation and brackets around it. Nothing but http and https becomes a link.
 */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_START)) {
    const start = m.index!;
    const link = trimLink(m[0]);
    if (!isLink(link)) continue;
    if (start > last) parts.push({ type: "text", text: text.slice(last, start) });
    parts.push({ type: "link", text: link, href: link });
    last = start + link.length;
  }
  if (last < text.length) parts.push({ type: "text", text: text.slice(last) });
  return parts;
}

/** What a chip or a card can name. An invoice or a meeting only comes as a card, from its link. */
export const RECORD_KINDS = ["client", "matter", "document", "event", "invoice", "meeting"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

const RECORD_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const isRecordId = new RegExp(`^${RECORD_ID}$`, "i");
export const isRecord = (kind: unknown, id: unknown) => (RECORD_KINDS as readonly unknown[]).includes(kind) && typeof id === "string" && isRecordId.test(id);

const HOST = "^(?:https?:\\/\\/[^/\\s]+)?";
const RECORD_PATH = new RegExp(`${HOST}\\/(clients|matters|docs|invoices|meetings|calendar\\/event)\\/(${RECORD_ID})(?:[/?#][^\\s]*)?$`, "i");
const EVENT_CARD = new RegExp(`${HOST}\\/calendar\\?(?:[^#\\s]*&)?event=(${RECORD_ID})(?:[&#][^\\s]*)?$`, "i");
const KIND_OF: Record<string, RecordKind> = { clients: "client", matters: "matter", docs: "document", invoices: "invoice", meetings: "meeting", "calendar/event": "event" };

/**
 * A link to a record of Spector's, on any host, as copied from the address bar: a client, a matter, a document, an
 * event (its page, or its card on the calendar), an invoice or a meeting. Null for any other: only these unfold into a card.
 */
export function recordLink(href: string): { href: string; kind: RecordKind; id: string } | null {
  const m = RECORD_PATH.exec(href);
  if (m) return { href, kind: KIND_OF[m[1]!.toLowerCase()]!, id: m[2]!.toLowerCase() };
  const event = EVENT_CARD.exec(href);
  return event && { href, kind: "event", id: event[1]!.toLowerCase() };
}
