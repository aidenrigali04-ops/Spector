import type { MessageBody } from "./types";

/** The longest message, in characters of its plain text. The database refuses longer. */
export const MESSAGE_LIMIT = 40_000;
export const MESSAGE_TOO_LONG = "Messages can be up to 40,000 characters.";

type Node = { type?: unknown; text?: unknown; attrs?: unknown; content?: unknown; marks?: unknown };

const isObject = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The message schema. Blocks: paragraph, blockquote (of paragraphs), bulletList and orderedList (of listItems, each
 * one paragraph), codeBlock (plain text). Inline: text (with at most the marks bold, italic, strike and code, each
 * once), hardBreak and mention. Anything else (another node type, an unknown mark, an attribute that isn't plain
 * data) is refused. Text is never HTML: a `<script>` in a text node is valid text, drawn as text.
 */
export function isValidBody(body: unknown): body is MessageBody {
  if (!isObject(body) || body.type !== "doc" || !Array.isArray(body.content)) return false;
  return body.content.every(isBlock);
}

const MARK_TYPES = new Set(["bold", "italic", "strike", "code"]);

function isParagraph(p: unknown): boolean {
  if (!isObject(p) || p.type !== "paragraph" || p.marks !== undefined) return false;
  if (p.content === undefined) return true;
  return Array.isArray(p.content) && p.content.every(isInline);
}

function isBlock(b: unknown): boolean {
  if (!isObject(b) || b.marks !== undefined) return false;
  switch (b.type) {
    case "paragraph":
      return isParagraph(b);
    case "blockquote":
      return Array.isArray(b.content) && b.content.length > 0 && b.content.every(isParagraph);
    case "bulletList":
    case "orderedList": {
      if (b.attrs !== undefined) {
        const start = isObject(b.attrs) ? (b.attrs as { start?: unknown }).start : undefined;
        if (b.type !== "orderedList" || typeof start !== "number" || !Number.isInteger(start) || start < 0) return false;
      }
      return (
        Array.isArray(b.content) &&
        b.content.length > 0 &&
        b.content.every((li) => isObject(li) && li.type === "listItem" && Array.isArray(li.content) && li.content.length === 1 && isParagraph(li.content[0]))
      );
    }
    case "codeBlock":
      return (
        b.content === undefined ||
        (Array.isArray(b.content) &&
          b.content.length === 1 &&
          isObject(b.content[0]) &&
          b.content[0].type === "text" &&
          typeof b.content[0].text === "string" &&
          b.content[0].marks === undefined)
      );
    default:
      return false;
  }
}

function isInline(n: unknown): boolean {
  if (!isObject(n)) return false;
  if (n.type !== "text" && n.marks !== undefined) return false;
  switch (n.type) {
    case "text": {
      if (typeof n.text !== "string" || n.text.length === 0 || n.content !== undefined) return false;
      if (n.marks === undefined) return true;
      if (!Array.isArray(n.marks) || n.marks.length === 0) return false;
      const seen = new Set<string>();
      return n.marks.every((m) => {
        if (!isObject(m) || typeof m.type !== "string" || !MARK_TYPES.has(m.type) || seen.has(m.type)) return false;
        if (Object.keys(m).some((k) => k !== "type")) return false;
        seen.add(m.type);
        return true;
      });
    }
    case "hardBreak":
      return n.content === undefined && n.text === undefined;
    case "mention": {
      if (!isObject(n.attrs) || n.content !== undefined) return false;
      const { id, label } = n.attrs as { id?: unknown; label?: unknown };
      return typeof id === "string" && id.length > 0 && (label === undefined || label === null || typeof label === "string");
    }
    default:
      return false;
  }
}

function inlineText(nodes: Node[] | undefined): string {
  return (
    nodes
      ?.map((n) => {
        if (n.type === "text") return n.text as string;
        if (n.type === "hardBreak") return "\n";
        if (n.type === "mention") {
          const { id, label } = n.attrs as { id: string; label?: string | null };
          return `@${label || id}`;
        }
        return "";
      })
      .join("") ?? ""
  );
}

/** The plain text of a body: blocks on their own lines, list items and quoted lines one per line, mentions as "@Name". */
export function bodyText(body: MessageBody): string {
  const lines: string[] = [];
  for (const b of body.content as Node[]) {
    const kids = (b.content as Node[] | undefined) ?? [];
    if (b.type === "paragraph") lines.push(inlineText(kids));
    else if (b.type === "blockquote") for (const p of kids) lines.push(inlineText(p.content as Node[] | undefined));
    else if (b.type === "bulletList" || b.type === "orderedList")
      for (const li of kids) lines.push(inlineText(((li.content as Node[] | undefined)?.[0]?.content as Node[] | undefined) ?? []));
    else if (b.type === "codeBlock") lines.push((kids[0]?.text as string | undefined) ?? "");
  }
  return lines.join("\n");
}

/** A body from typed text: one paragraph per line, as the Slice 1 composer sends it. */
export function textBody(text: string): MessageBody {
  return {
    type: "doc",
    content: text.split("\n").map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  };
}
