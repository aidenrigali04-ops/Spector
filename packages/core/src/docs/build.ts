/*
 * Plain builders for document content, so seeds, templates and the server can write a document
 * without Tiptap. DocJSON is structurally compatible with Tiptap's JSONContent.
 */

export type DocJSON = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocJSON[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
};

/** A text node, with marks when it has any. */
export type Run = DocJSON & { type: "text"; text: string };

const text = (value: string, marks?: string[]): Run => ({
  type: "text",
  text: value,
  ...(marks ? { marks: marks.map((type) => ({ type })) } : {}),
});

export const bold = (value: string): Run => text(value, ["bold"]);
export const italic = (value: string): Run => text(value, ["italic"]);

/** Text nodes can't be empty in Tiptap, so empty strings are dropped. */
const runs = (items: (string | DocJSON)[]): DocJSON[] =>
  items.filter((r) => r !== "").map((r) => (typeof r === "string" ? text(r) : r));

/** A footnote, where its reference stands in a paragraph's text (footnotes.ts): its own text in it. */
export function footnote(...items: (string | DocJSON)[]): DocJSON {
  const content = runs(items);
  return content.length ? { type: "footnote", content } : { type: "footnote" };
}

export function para(...items: (string | DocJSON)[]): DocJSON {
  const content = runs(items);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

export function heading(level: 1 | 2 | 3, value: string): DocJSON {
  const content = runs([value]);
  return content.length
    ? { type: "heading", attrs: { level }, content }
    : { type: "heading", attrs: { level } };
}

const list = (type: "orderedList" | "bulletList", items: string[]): DocJSON => ({
  type,
  content: items.map((item) => ({ type: "listItem", content: [para(item)] })),
});

export const numbered = (items: string[]): DocJSON => list("orderedList", items);
export const bullets = (items: string[]): DocJSON => list("bulletList", items);

export const doc = (...blocks: DocJSON[]): DocJSON => ({ type: "doc", content: blocks });
