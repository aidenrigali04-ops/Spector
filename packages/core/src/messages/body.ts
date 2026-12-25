import type { MessageBody } from "./types";

/** The longest message, in characters of its plain text. The database refuses longer. */
export const MESSAGE_LIMIT = 40_000;
export const MESSAGE_TOO_LONG = "Messages can be up to 40,000 characters.";

type Node = { type?: unknown; text?: unknown; attrs?: unknown; content?: unknown; marks?: unknown };

const isObject = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Slice 1's schema: a doc of paragraphs, each holding text, hard breaks and mentions. Anything else (another node
 * type, marks, HTML in an attribute, a mention without an id) is refused. Text is never HTML: a `<script>` in a
 * text node is valid text, drawn as text.
 */
export function isValidBody(body: unknown): body is MessageBody {
  if (!isObject(body) || body.type !== "doc" || !Array.isArray(body.content)) return false;
  return body.content.every((p) => {
    if (!isObject(p) || p.type !== "paragraph" || p.marks !== undefined) return false;
    if (p.content === undefined) return true;
    return Array.isArray(p.content) && p.content.every(isInline);
  });
}

function isInline(n: unknown): boolean {
  if (!isObject(n) || n.marks !== undefined) return false;
  switch (n.type) {
    case "text":
      return typeof n.text === "string" && n.text.length > 0 && n.content === undefined;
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

/** The plain text of a body: paragraphs on their own lines, mentions as "@Name". */
export function bodyText(body: MessageBody): string {
  return body.content
    .map((p) =>
      ((p as Node).content as Node[] | undefined)
        ?.map((n) => {
          if (n.type === "text") return n.text as string;
          if (n.type === "hardBreak") return "\n";
          if (n.type === "mention") {
            const { id, label } = n.attrs as { id: string; label?: string | null };
            return `@${label || id}`;
          }
          return "";
        })
        .join("") ?? "",
    )
    .join("\n");
}

/** A body from typed text: one paragraph per line, as the Slice 1 composer sends it. */
export function textBody(text: string): MessageBody {
  return {
    type: "doc",
    content: text.split("\n").map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  };
}
