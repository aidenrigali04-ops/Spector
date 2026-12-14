/*
 * The templates' markup, as the migration stores it, read into the editor's document (ProseMirror JSON).
 *
 *   # Heading / ## Subheading       a heading
 *   - item                          a bullet list item (consecutive ones make one list)
 *   **bold**                        bold text
 *   {{Client.Name}}                 a variable, filled from the record or by hand
 *   [[signature:client]]            a field for the recipient signing as `client`; kinds in fields.ts
 *   [[checkbox:client:Label text]]  a field with a label
 *
 * Blank lines separate paragraphs; a single line break inside a paragraph is a hard break. Field ids are
 * stable for a given body (the kind, role and how many came before), so the same template always places the
 * same fields.
 */
import { FIELD_KINDS, type FieldKind } from "./fields";

export type PMMark = { type: string; attrs?: Record<string, unknown> };
export type PMNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: PMMark[];
};
export type PMDoc = { type: "doc"; content: PMNode[] };

const TOKEN = /(\{\{[A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*\}\}|\[\[[a-z]+:[a-z][a-z0-9_]*(?::[^\]]{1,200})?\]\]|\*\*[^*]+\*\*)/g;

export function markupToDoc(markup: string): PMDoc {
  const counter = new Map<string, number>();
  const fieldId = (kind: string, role: string) => {
    const key = `${kind}-${role}`;
    const n = (counter.get(key) ?? 0) + 1;
    counter.set(key, n);
    return `${key}-${n}`;
  };

  const inline = (line: string): PMNode[] => {
    const out: PMNode[] = [];
    for (const part of line.split(TOKEN)) {
      if (!part) continue;
      if (part.startsWith("{{")) {
        out.push({ type: "agreementVariable", attrs: { key: part.slice(2, -2) } });
      } else if (part.startsWith("[[")) {
        const [kind, role, ...label] = part.slice(2, -2).split(":");
        if (!FIELD_KINDS.includes(kind as FieldKind)) {
          out.push({ type: "text", text: part });
          continue;
        }
        out.push({
          type: "agreementField",
          attrs: {
            id: fieldId(kind!, role!),
            kind,
            role,
            required: kind !== "checkbox",
            label: label.length > 0 ? label.join(":") : null,
          },
        });
      } else if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        out.push(...inline(part.slice(2, -2)).map((n) => (n.type === "text" ? { ...n, marks: [{ type: "bold" }] } : n)));
      } else {
        out.push({ type: "text", text: part });
      }
    }
    return out;
  };

  const lines = (block: string): PMNode[] => {
    const out: PMNode[] = [];
    block.split("\n").forEach((line, i) => {
      if (i > 0) out.push({ type: "hardBreak" });
      out.push(...inline(line));
    });
    return out;
  };

  const content: PMNode[] = [];
  const blocks = markup.replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
  for (const raw of blocks) {
    const block = raw.trim();
    if (!block) continue;
    const heading = /^(#{1,3}) ([\s\S]*)$/.exec(block);
    if (heading) {
      content.push({ type: "heading", attrs: { level: heading[1]!.length }, content: inline(heading[2]!.trim()) });
      continue;
    }
    const rows = block.split("\n");
    if (rows.every((r) => r.startsWith("- "))) {
      content.push({
        type: "bulletList",
        content: rows.map((r) => ({ type: "listItem", content: [{ type: "paragraph", content: inline(r.slice(2)) }] })),
      });
      continue;
    }
    content.push({ type: "paragraph", content: lines(block) });
  }
  return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] };
}

/** Every node in a document, depth first. */
export function* walk(node: PMNode | PMDoc): Generator<PMNode> {
  yield node as PMNode;
  for (const child of node.content ?? []) yield* walk(child);
}

/**
 * A document written back as markup, for the chat to read and rewrite: headings, bullet lists, bold, variables and
 * fields as above. Markup has no italics, underline or numbered lists: italic and underlined text reads plain, and a
 * numbered list reads as numbered lines.
 */
export function docToMarkup(doc: PMDoc): string {
  const inline = (nodes: PMNode[] | undefined): string =>
    (nodes ?? [])
      .map((n) => {
        if (n.type === "text") {
          const text = n.text ?? "";
          return n.marks?.some((m) => m.type === "bold") && text.trim() ? `**${text}**` : text;
        }
        if (n.type === "hardBreak") return "\n";
        if (n.type === "agreementVariable") return `{{${String(n.attrs?.key ?? "")}}}`;
        if (n.type === "agreementField") {
          const label = typeof n.attrs?.label === "string" && n.attrs.label ? `:${n.attrs.label}` : "";
          return `[[${String(n.attrs?.kind)}:${String(n.attrs?.role)}${label}]]`;
        }
        return inline(n.content);
      })
      .join("");
  const itemText = (item: PMNode) => (item.content ?? []).map((p) => inline(p.content).replace(/\n/g, " ")).join(" ");

  const blocks: string[] = [];
  for (const b of doc.content) {
    if (b.type === "heading") {
      const level = Math.min(3, Math.max(1, Number(b.attrs?.level ?? 2)));
      const text = inline(b.content).replace(/\n/g, " ").trim();
      if (text) blocks.push(`${"#".repeat(level)} ${text}`);
    } else if (b.type === "bulletList") {
      const items = (b.content ?? []).map((i) => `- ${itemText(i)}`);
      if (items.length > 0) blocks.push(items.join("\n"));
    } else if (b.type === "orderedList") {
      const start = Number(b.attrs?.start ?? 1);
      const items = (b.content ?? []).map((i, n) => `${start + n}. ${itemText(i)}`);
      if (items.length > 0) blocks.push(items.join("\n"));
    } else {
      const text = inline(b.content).trim();
      if (text) blocks.push(text);
    }
  }
  return blocks.join("\n\n");
}
