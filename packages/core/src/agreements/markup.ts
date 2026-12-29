/*
 * The templates' markup, as the migration stores it, read into the editor's document (ProseMirror JSON).
 *
 *   # Heading / ## Subheading       a heading
 *   - item                          a bullet list item (consecutive ones make one list)
 *     - sub item                    two spaces in per level: a list inside the item above
 *   1. item                         a numbered list item, numbered from the first
 *   **bold**                        bold text
 *   {{Client.Name}}                 a variable, filled from the record or by hand
 *   [[signature:client]]            a field for the recipient signing as `client`; kinds in fields.ts
 *   [[checkbox:client:Label text]]  a field with a label
 *   [[text?:firm:Note]]             `?` after the kind: optional; `!`: required. Without either, every field is
 *                                   required but a checkbox
 *   [[dropdown:client:Billing=Monthly|Quarterly]]
 *                                   a dropdown's choices after `=`, split by `|` (none: the signer types an answer)
 *   [[fees]]                        a fee table, its rows on the lines under it: service | flat, hourly or how many |
 *   Lease review | flat | 1,500     price | what's included. An empty price is still to be filled in
 *
 * Blank lines separate paragraphs; a single line break inside a paragraph is a hard break. Field ids are
 * stable for a given body (the kind, role and how many came before), so the same template always places the
 * same fields. Markup has no empty paragraph: blank lines only separate.
 */
import { FEE_TABLE, FEES_MARKUP, feeRowsInMarkup, feeRowsOf, feeTableMarkup, feeTablesApart } from "./fee-table";
import { cleanChoices, FIELD_KINDS, type FieldKind } from "./fields";

export type PMMark = { type: string; attrs?: Record<string, unknown> };
export type PMNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: PMMark[];
};
export type PMDoc = { type: "doc"; content: PMNode[] };

const TOKEN = /(\{\{[A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*\}\}|\[\[[a-z]+[?!]?:[a-z][a-z0-9_]*(?::[^\]]{1,2400})?\]\]|\*\*[^*]+\*\*)/g;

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
        const [written, role, ...label] = part.slice(2, -2).split(":");
        const flag = written!.at(-1) === "?" || written!.at(-1) === "!" ? written!.at(-1) : "";
        const kind = flag ? written!.slice(0, -1) : written!;
        if (!FIELD_KINDS.includes(kind as FieldKind)) {
          out.push({ type: "text", text: part });
          continue;
        }
        let labelText = label.length > 0 ? label.join(":") : null;
        let choices: string[] | null = null;
        const split = kind === "dropdown" && labelText !== null ? labelText.indexOf("=") : -1;
        if (split >= 0) {
          choices = cleanChoices(labelText!.slice(split + 1).split("|"));
          labelText = labelText!.slice(0, split).trim() || null;
        }
        out.push({
          type: "agreementField",
          attrs: {
            id: fieldId(kind, role!),
            kind,
            role,
            required: flag === "?" ? false : flag === "!" ? true : kind !== "checkbox",
            label: labelText,
            ...(kind === "dropdown" ? { choices } : {}),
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
  const blocks = feeTablesApart(markup.replace(/\r\n/g, "\n")).trim().split(/\n\s*\n/);
  for (const raw of blocks) {
    const block = raw.trim();
    if (!block) continue;
    const heading = /^(#{1,3}) ([\s\S]*)$/.exec(block);
    if (heading) {
      content.push({ type: "heading", attrs: { level: heading[1]!.length }, content: inline(heading[2]!.trim()) });
      continue;
    }
    // With no rows under it, it says nothing.
    if (block === FEES_MARKUP) continue;
    const fees = feeRowsInMarkup(block);
    if (fees) {
      content.push({ type: FEE_TABLE, attrs: { rows: fees } });
      continue;
    }
    const lists = listsIn(raw.replace(/^\n+|\n+$/g, "").split("\n"), inline);
    if (lists) {
      content.push(...lists);
      continue;
    }
    content.push({ type: "paragraph", content: lines(block) });
  }
  return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] };
}

const LIST_ROW = /^( *)(?:-|(\d{1,9})\.) (.*)$/;

/**
 * A block whose every line is a list item ("- " or "1. "), as lists: two more spaces in puts an item in a list
 * inside the item above, and a change from bullets to numbers at one level starts a new list. Null for a block
 * that isn't all list items.
 */
function listsIn(rows: string[], inline: (line: string) => PMNode[]): PMNode[] | null {
  const parsed = rows.map((r) => LIST_ROW.exec(r));
  if (parsed.length === 0 || parsed.some((p) => !p)) return null;
  let i = 0;
  const build = (indent: number): PMNode => {
    const ordered = parsed[i]![2] !== undefined;
    const list: PMNode = ordered
      ? { type: "orderedList", attrs: { start: Number(parsed[i]![2]) }, content: [] }
      : { type: "bulletList", content: [] };
    while (i < parsed.length) {
      const [, spaces, number, text] = parsed[i]!;
      const at = spaces!.length;
      if (at < indent) break;
      const last = list.content!.at(-1);
      if (at > indent && last) {
        last.content!.push(build(at));
        continue;
      }
      if ((number !== undefined) !== ordered) break;
      list.content!.push({ type: "listItem", content: [{ type: "paragraph", content: inline(text!) }] });
      i += 1;
    }
    return list;
  };
  const out: PMNode[] = [];
  while (i < parsed.length) out.push(build(parsed[i]![1]!.length));
  return out;
}

/** Every node in a document, depth first. */
export function* walk(node: PMNode | PMDoc): Generator<PMNode> {
  yield node as PMNode;
  for (const child of node.content ?? []) yield* walk(child);
}

/**
 * A document written back as markup, for the chat to read and rewrite: headings, bullet and numbered lists (nested
 * ones indented), bold, variables and fields as above, a field's required flag when it isn't the usual. Markup has no
 * italics, underline or empty paragraphs: italic and underlined text reads plain, and an empty paragraph goes.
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
          const written = typeof n.attrs?.label === "string" ? n.attrs.label : "";
          const choices = n.attrs?.kind === "dropdown" ? cleanChoices(n.attrs.choices) : null;
          // A choice can't hold the `|` between choices or the `]` that closes the field; a dropdown's label, even one
          // with no choices, can't hold the `=` that would start them.
          const own = n.attrs?.kind === "dropdown" ? written.replaceAll("=", "-") : written;
          const label = choices
            ? `:${own}=${choices.map((c) => c.replaceAll("|", "/").replaceAll("]", ")")).join("|")}`
            : own
              ? `:${own}`
              : "";
          const usual = n.attrs?.kind !== "checkbox";
          const flag = typeof n.attrs?.required !== "boolean" || n.attrs.required === usual ? "" : n.attrs.required ? "!" : "?";
          return `[[${String(n.attrs?.kind)}${flag}:${String(n.attrs?.role)}${label}]]`;
        }
        return inline(n.content);
      })
      .join("");
  const isList = (n: PMNode) => n.type === "bulletList" || n.type === "orderedList";
  // A list's lines, each item's own text first and any list inside it two spaces further in.
  const listLines = (list: PMNode, depth: number): string[] => {
    const start = Number(list.attrs?.start ?? 1);
    return (list.content ?? []).flatMap((item, n) => {
      const marker = list.type === "orderedList" ? `${start + n}.` : "-";
      const own = (item.content ?? []).filter((c) => !isList(c));
      const text = own.map((p) => inline(p.content).replace(/\n/g, " ")).join(" ");
      return [`${"  ".repeat(depth)}${marker} ${text}`, ...(item.content ?? []).filter(isList).flatMap((l) => listLines(l, depth + 1))];
    });
  };

  const blocks: string[] = [];
  for (const b of doc.content) {
    if (b.type === "heading") {
      const level = Math.min(3, Math.max(1, Number(b.attrs?.level ?? 2)));
      const text = inline(b.content).replace(/\n/g, " ").trim();
      if (text) blocks.push(`${"#".repeat(level)} ${text}`);
    } else if (isList(b)) {
      const items = listLines(b, 0);
      if (items.length > 0) blocks.push(items.join("\n"));
    } else if (b.type === FEE_TABLE) {
      const rows = feeRowsOf(b);
      if (rows.length > 0) blocks.push(feeTableMarkup(rows));
    } else {
      const text = inline(b.content).trim();
      if (text) blocks.push(text);
    }
  }
  return blocks.join("\n\n");
}
