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

const isLink = (s: string) => /^https?:\/\/[^/?#]+/i.test(s);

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

/**
 * A link to a Spector client or matter (`/clients/<id>` or `/matters/<id>`, on any host, as copied from the address
 * bar), or null. Only these unfold into a preview; outside links stay plain.
 */
export function recordLink(href: string): { href: string; kind: "client" | "matter"; id: string } | null {
  const m = /^(?:https?:\/\/[^/\s]+)?\/(clients|matters)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#][^\s]*)?$/i.exec(href);
  if (!m) return null;
  return { href, kind: m[1]!.toLowerCase() === "clients" ? "client" : "matter", id: m[2]!.toLowerCase() };
}
