import { openZip } from "@spector/core/zip";

/*
 * The words of a Word file, read in the visitor's browser so the file never leaves it. Paragraphs come apart by a blank
 * line, and a footnote's words follow the paragraph that points to it, because briefs keep half their citations there.
 * Deleted and moved-away text is left out, and so are the hidden field codes Word marks citations with.
 */

/** A tag with its slash, name (any namespace prefix dropped) and attributes, or the text between two tags. */
const TOKEN = /<(\/?)(?:[\w.-]+:)?([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
/** Text here is a deletion, the place something was moved from, or a second copy for older programs. */
const LEFT_OUT = new Set(["del", "moveFrom", "Fallback"]);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decoded = (xml: string) =>
  xml.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (_, hex: string, dec: string, name: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name]!));

function words(xml: string, note: (kind: string, id: string) => string): string {
  let out = "";
  let inRun = 0;
  let inText = false;
  let leftOut = 0;
  let waiting: string[] = [];
  for (const [, slash, name, attributes, alone, text] of xml.matchAll(TOKEN)) {
    if (text !== undefined) {
      if (inText && leftOut === 0) out += decoded(text);
      continue;
    }
    const opens = !slash && !alone;
    if (LEFT_OUT.has(name!)) leftOut += slash ? -1 : opens ? 1 : 0;
    else if (name === "r") inRun += slash ? -1 : opens ? 1 : 0;
    else if (name === "t") inText = opens;
    else if (name === "p" && (slash || alone)) {
      out += ["", ...waiting, ""].join("\n\n");
      waiting = [];
    } else if (!slash && inRun > 0 && leftOut === 0) {
      if (name === "tab") out += "\t";
      else if (name === "br" || name === "cr") out += "\n";
      else if (name === "noBreakHyphen") out += "-";
      else if (name === "footnoteReference" || name === "endnoteReference") {
        const id = /\s(?:[\w.-]+:)?id\s*=\s*["']([^"']*)["']/.exec(attributes!)?.[1];
        if (id !== undefined) waiting.push(note(name, id));
      }
    }
  }
  return out;
}

/** The part another part names as its document, footnotes or endnotes. */
function related(rels: string | null, kind: string): string | null {
  for (const [tag] of (rels ?? "").matchAll(/<(?:[\w.-]+:)?Relationship\s[^>]*>/g)) {
    if (new RegExp(`\\sType\\s*=\\s*["'][^"']*/${kind}["']`).test(tag)) return /\sTarget\s*=\s*["']([^"']*)["']/.exec(tag)?.[1] ?? null;
  }
  return null;
}

/** The notes of a part, by their number in the file. */
function notes(xml: string | null, element: string): Map<string, string> {
  const each = new RegExp(`<(?:[\\w.-]+:)?${element}\\s[^>]*?id\\s*=\\s*["']([^"']*)["'][^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${element}>`, "g");
  return new Map([...(xml ?? "").matchAll(each)].map(([, id, inner]) => [id!, words(inner!, () => "").trim()]));
}

/** A .docx as plain text. Throws when the file isn't one. */
export async function readWord(bytes: Uint8Array): Promise<string> {
  const zip = openZip(bytes);
  const main = related(await zip.text("_rels/.rels"), "officeDocument")?.replace(/^\//, "") ?? "word/document.xml";
  const document = await zip.text(main);
  if (document === null || !/<(?:[\w.-]+:)?document[\s>]/.test(document)) throw new Error("not a word file");
  const folder = main.slice(0, main.lastIndexOf("/") + 1);
  const rels = await zip.text(`${folder}_rels/${main.slice(folder.length)}.rels`);
  const part = async (kind: string) => {
    const target = related(rels, kind);
    return target === null ? null : zip.text(target.startsWith("/") ? target.slice(1) : folder + target);
  };
  const [foot, end] = [notes(await part("footnotes"), "footnote"), notes(await part("endnotes"), "endnote")];
  return words(document, (kind, id) => (kind === "footnoteReference" ? foot : end).get(id) ?? "")
    .replace(/[ \u00a0]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
