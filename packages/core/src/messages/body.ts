import { isAddress, isRecord } from "./links";
import type { MessageBody, MessageRecord, MessageRow } from "./types";

/** The longest message, in characters of its plain text. The database refuses longer. */
export const MESSAGE_LIMIT = 40_000;
export const MESSAGE_TOO_LONG = "Messages can be up to 40,000 characters.";

type Node = { type?: unknown; text?: unknown; attrs?: unknown; content?: unknown; marks?: unknown };

const isObject = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The message schema. Blocks: paragraph, blockquote (of paragraphs), bulletList and orderedList (of listItems, each
 * one paragraph), codeBlock (plain text). Inline: text, mention and record (with at most the marks bold, italic and
 * strike, each once; text and a record also link, with its address, and text also code) and hardBreak. Anything else
 * is refused, down to a key it doesn't name, so nothing travels in a message unseen. A record is its kind and its id:
 * what it's called is read by whoever may open it. Text is never HTML: a `<script>` in a text node is valid text,
 * drawn as text.
 */
export function isValidBody(body: unknown): body is MessageBody {
  return isNode(body, "doc", ["content"]) && Array.isArray(body.content) && body.content.every(isBlock);
}

const MARK_TYPES = new Set(["bold", "italic", "strike", "code"]);

/** A node of this type with no keys but these. */
function isNode(n: unknown, type: string, keys: string[]): n is Node {
  return isObject(n) && n.type === type && hasOnly(n, ["type", ...keys]);
}

const hasOnly = (o: object, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

/** A list of at least one, each of which passes. */
const some = (list: unknown, each: (x: unknown) => boolean) => Array.isArray(list) && list.length > 0 && list.every(each);

function isParagraph(p: unknown): boolean {
  return isNode(p, "paragraph", ["content"]) && (p.content === undefined || (Array.isArray(p.content) && p.content.every(isInline)));
}

function isListItem(li: unknown): boolean {
  return isNode(li, "listItem", ["content"]) && Array.isArray(li.content) && li.content.length === 1 && isParagraph(li.content[0]);
}

function isBlock(b: unknown): boolean {
  if (isParagraph(b)) return true;
  if (isNode(b, "blockquote", ["content"])) return some(b.content, isParagraph);
  if (isNode(b, "bulletList", ["content"])) return some(b.content, isListItem);
  if (isNode(b, "orderedList", ["content", "attrs"])) return (b.attrs === undefined || isStart(b.attrs)) && some(b.content, isListItem);
  if (isNode(b, "codeBlock", ["content"])) {
    if (b.content === undefined) return true;
    return Array.isArray(b.content) && b.content.length === 1 && isNode(b.content[0], "text", ["text"]) && typeof (b.content[0] as Node).text === "string";
  }
  return false;
}

function isStart(attrs: unknown): boolean {
  if (!isObject(attrs) || !hasOnly(attrs, ["start"])) return false;
  const { start } = attrs as { start?: unknown };
  return typeof start === "number" && Number.isInteger(start) && start >= 0;
}

function isInline(n: unknown): boolean {
  if (isNode(n, "hardBreak", [])) return true;
  if (isNode(n, "text", ["text", "marks"])) return typeof n.text === "string" && n.text.length > 0 && areMarks(n.marks, "text");
  if (isNode(n, "record", ["attrs", "marks"])) {
    const { kind, id } = (isObject(n.attrs) && hasOnly(n.attrs, ["kind", "id"]) ? n.attrs : {}) as { kind?: unknown; id?: unknown };
    return isRecord(kind, id) && areMarks(n.marks, "record");
  }
  if (!isNode(n, "mention", ["attrs", "marks"]) || !isObject(n.attrs) || !hasOnly(n.attrs, ["id", "label"])) return false;
  const { id, label } = n.attrs as { id?: unknown; label?: unknown };
  return typeof id === "string" && id.length > 0 && (label === undefined || label === null || typeof label === "string") && areMarks(n.marks, "mention");
}

/** Marks, each once. Only text can be code, and only text and records can lead somewhere. */
function areMarks(marks: unknown, on: "text" | "record" | "mention"): boolean {
  if (marks === undefined) return true;
  const seen = new Set<unknown>();
  return some(marks, (m) => {
    if (!isObject(m) || seen.has(m.type)) return false;
    seen.add(m.type);
    if (m.type === "link") return on !== "mention" && hasOnly(m, ["type", "attrs"]) && isObject(m.attrs) && hasOnly(m.attrs, ["href"]) && isAddress(String((m.attrs as { href?: unknown }).href));
    return hasOnly(m, ["type"]) && MARK_TYPES.has(m.type as string) && (on === "text" || m.type !== "code");
  });
}

/** Where text, or a record, leads when it's words for an address. */
export function hrefOf(n: unknown): string | null {
  const marks = isObject(n) && Array.isArray(n.marks) ? (n.marks as Node[]) : [];
  const href = (marks.find((m) => m?.type === "link")?.attrs as { href?: unknown } | undefined)?.href;
  return typeof href === "string" && isAddress(href) ? href : null;
}

/** What a record is called to someone who may not open it. */
export const byKind = (kind: string) => `[${kind}]`;

function inlineText(nodes: Node[] = [], records: readonly MessageRecord[], other?: string): string {
  const said = (n: Node): string => {
    if (n.type === "hardBreak") return "\n";
    if (n.type === "record") {
      const { kind, id } = n.attrs as { kind: string; id: string };
      return records.find((r) => r.kind === kind && r.id === id.toLowerCase())?.title ?? other ?? byKind(kind);
    }
    if (n.type === "mention") {
      const { id, label } = n.attrs as { id: string; label?: string | null };
      return `@${label || id}`;
    }
    return n.type === "text" ? (n.text as string) : "";
  };
  return nodes
    .map((n, i) => {
      const href = hrefOf(n);
      return `${said(n)}${href && hrefOf(nodes[i + 1]) !== href ? ` (${href})` : ""}`;
    })
    .join("");
}

/**
 * The plain text of a body, for search, previews and notifications: blocks on their own lines, list items one per
 * line with their bullet or number, quoted lines one per line, mentions as "@Name", an address after the words that
 * lead to it. A record is only its kind, "[matter]", since what's stored is the same for everyone; `records` are those
 * one reader may open, which this then names, and `other` is what to call the rest.
 */
export function bodyText(body: MessageBody, records: readonly MessageRecord[] = [], other?: string): string {
  const lines: string[] = [];
  const inline = (n: Node | undefined) => inlineText(n?.content as Node[] | undefined, records, other);
  for (const b of body.content as Node[]) {
    const kids = (b.content as Node[] | undefined) ?? [];
    if (b.type === "paragraph") lines.push(inline(b));
    else if (b.type === "blockquote") for (const p of kids) lines.push(inline(p));
    else if (b.type === "bulletList" || b.type === "orderedList") {
      const start = b.type === "orderedList" ? listStart(b.attrs) : null;
      kids.forEach((li, k) => lines.push(`${start === null ? "•" : `${start + k}.`} ${inline((li.content as Node[] | undefined)?.[0])}`));
    } else if (b.type === "codeBlock") lines.push((kids[0]?.text as string | undefined) ?? "");
  }
  return lines.join("\n");
}

/** A message's plain text for one reader, who sees by name the records its chips are for and they may open. */
export const textOf = (m: Pick<MessageRow, "body" | "bodyText" | "records">): string => namedText(m.body, m.records, m.bodyText);

/**
 * The same, for a line about a message. `text` is its plain text, which it stays when there's no record to name, or when
 * the body isn't one Spector made: someone can store any with the database's own function.
 */
export const namedText = (body: MessageBody, records: readonly MessageRecord[] | null | undefined, text: string): string =>
  records?.length && isValidBody(body) ? bodyText(body, records) : text;

/** The number an ordered list starts at. */
export function listStart(attrs: unknown): number {
  return isStart(attrs) ? ((attrs as { start: number }).start) : 1;
}

/** A body from typed text: one paragraph per line, as the Slice 1 composer sends it. */
export function textBody(text: string): MessageBody {
  return {
    type: "doc",
    content: text.split("\n").map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  };
}
