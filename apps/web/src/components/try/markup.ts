import { bold, bullets, doc, heading, numbered, para, type DocJSON } from "@spector/core/docs";

/** The sample documents are written as short markup: # and ## headings, - and 1. lists, **bold**, a blank line between. */

const inline = (line: string): (string | DocJSON)[] =>
  line
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((part) => (part.startsWith("**") ? bold(part.slice(2, -2)) : part));

export function toDoc(markup: string): DocJSON {
  const blocks = markup
    .trim()
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split("\n").map((l) => l.trim());
      const first = lines[0]!;
      if (first.startsWith("## ")) return heading(2, first.slice(3));
      if (first.startsWith("# ")) return heading(1, first.slice(2));
      if (lines.every((l) => l.startsWith("- "))) return bullets(lines.map((l) => l.slice(2)));
      if (lines.every((l) => /^\d+\. /.test(l))) return numbered(lines.map((l) => l.replace(/^\d+\. /, "")));
      return para(...lines.flatMap((l, i) => (i === 0 ? inline(l) : [{ type: "hardBreak" }, ...inline(l)])));
    });
  return doc(...blocks);
}

/** A document's words, one line per block. */
export function docText(node: DocJSON): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  const parts = (node.content ?? []).map(docText);
  return node.type === "paragraph" || node.type === "heading" ? parts.join("") : parts.join("\n");
}

/** The first lines of a document, for its thumbnail. */
export function firstLines(node: DocJSON, count = 7): { text: string; heading: boolean }[] {
  return (node.content ?? [])
    .slice(0, count)
    .map((b) => ({ text: docText(b), heading: b.type === "heading" }))
    .filter((l) => l.text);
}

/** `find` replaced wherever a single run of text holds it. Null when it isn't there. */
export function replaceText(node: DocJSON, find: string, replace: string): DocJSON | null {
  let hit = false;
  const walk = (n: DocJSON): DocJSON => {
    if (n.type === "text" && n.text?.includes(find)) {
      hit = true;
      return { ...n, text: n.text.replace(find, () => replace) };
    }
    return n.content ? { ...n, content: n.content.map(walk) } : n;
  };
  const next = walk(node);
  return hit ? next : null;
}

/** Template markup with its {{variables}} filled. One nobody has filled reads as a labelled blank. */
export function fill(markup: string, terms: Record<string, string>): string {
  return markup.replace(/\{\{([^}]+)\}\}(\.?)/g, (_, key: string, stop: string) => {
    const value = terms[key]?.trim() || `[${termLabel(key)}]`;
    // "Bellhaven Marine Supply Inc." at the end of a sentence already has its full stop.
    return value.endsWith(".") ? value : value + stop;
  });
}

export const variablesIn = (markup: string): string[] => [...new Set([...markup.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]!))];

/** "Fee.HourlyRate" reads "Hourly rate"; "Client.Name" reads "Client name". */
export function termLabel(key: string): string {
  const [group, name] = key.split(".") as [string, string];
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const text = ["Fee", "Nda", "Engagement", "Terms"].includes(group) ? words : `${group} ${words}`;
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}
