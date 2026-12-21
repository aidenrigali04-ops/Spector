export type TextPart = { type: "text"; text: string } | { type: "link"; text: string; href: string };

const URL_START = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING = /[.,!?;:*_~]+$/;

/** Trims what a sentence put after a link: punctuation, and a closing bracket the link didn't open. */
function trimLink(raw: string): string {
  let s = raw;
  for (;;) {
    const before = s;
    s = s.replace(TRAILING, "");
    if (s.endsWith(")") && (s.match(/\(/g)?.length ?? 0) < (s.match(/\)/g)?.length ?? 0)) s = s.slice(0, -1);
    if (s === before) return s;
  }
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
    if (!/^https?:\/\/[^/?#]+/i.test(link)) continue;
    if (start > last) parts.push({ type: "text", text: text.slice(last, start) });
    parts.push({ type: "link", text: link, href: link });
    last = start + link.length;
  }
  if (last < text.length) parts.push({ type: "text", text: text.slice(last) });
  return parts;
}
