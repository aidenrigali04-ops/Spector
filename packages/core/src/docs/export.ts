import type { DocJSON } from "./build";

/*
 * What leaves Docs (Slice 7): a document downloaded as Word or PDF, or printed. Pure, so the server's converters
 * and the editor's print read the same rules.
 *
 * Suggestions (Suggesting mode) haven't been agreed, so a document goes out as if every one of them were rejected:
 * text or a node marked as an insertion is left out, text marked as a deletion is written as plain text, and a
 * suggested change of formatting (a modification) is ignored. Marks a converter doesn't know are skipped by it,
 * never a reason to refuse the document.
 */

/** The marks Suggesting mode puts on what it suggests. */
export const SUGGESTION_MARKS = ["insertion", "deletion", "modification"] as const;

const SUGGESTED = new Set<string>(SUGGESTION_MARKS);

const isInsertion = (node: DocJSON) => node.marks?.some((m) => m.type === "insertion") ?? false;

function withoutSuggestionMarks(node: DocJSON): DocJSON {
  if (!node.marks?.some((m) => SUGGESTED.has(m.type))) return node;
  const marks = node.marks.filter((m) => !SUGGESTED.has(m.type));
  const { marks: _gone, ...rest } = node;
  return marks.length ? { ...rest, marks } : rest;
}

/** A block that can't be empty in the editor's schema keeps an empty paragraph when its suggested content goes. */
const NEEDS_BLOCK = new Set(["listItem", "taskItem", "tableCell", "tableHeader", "blockquote"]);
const NEEDS_ITEM = new Set(["bulletList", "orderedList", "taskList"]);

function rejected(node: DocJSON): DocJSON {
  const clean = withoutSuggestionMarks(node);
  if (!clean.content) return clean;
  const content = clean.content.filter((child) => !isInsertion(child)).map(rejected);
  if (content.length === 0 && NEEDS_BLOCK.has(clean.type ?? ""))
    return { ...clean, content: [{ type: "paragraph" }] };
  return { ...clean, content };
}

/** Drops lists and tables left with nothing in them once their suggested parts are gone. */
function pruned(node: DocJSON): DocJSON | null {
  if (!node.content) return node;
  const content = node.content.map(pruned).filter((n): n is DocJSON => n !== null);
  if (content.length === 0 && (NEEDS_ITEM.has(node.type ?? "") || node.type === "table" || node.type === "tableRow"))
    return null;
  return content.length === node.content.length && content.every((c, i) => c === node.content![i])
    ? node
    : { ...node, content };
}

/**
 * The document as it goes out: every suggestion rejected. The same object when it has none, so a document without
 * suggestions costs a walk and nothing more.
 */
export function asRejected(content: DocJSON): DocJSON {
  if (!hasSuggestions(content)) return content;
  const out = pruned(rejected(content)) ?? { type: "doc", content: [] };
  if (out.type === "doc" && (out.content?.length ?? 0) === 0) return { ...out, content: [{ type: "paragraph" }] };
  return out;
}

/** Whether anything in the document is a suggestion. */
export function hasSuggestions(node: DocJSON): boolean {
  if (node.marks?.some((m) => SUGGESTED.has(m.type))) return true;
  return node.content?.some(hasSuggestions) ?? false;
}

/** The longest name a downloaded file is given, before its extension. */
export const MAX_FILE_NAME = 120;

/**
 * A downloaded file's name, from the document's title: the characters no computer allows in a name (and control
 * characters) taken out, spaces tidied, cut at MAX_FILE_NAME, and "Untitled document" when nothing is left.
 */
export function downloadName(title: string, extension: "docx" | "pdf"): string {
  const tidied =
    title
      .normalize("NFC")
      // Control characters, and what Windows, macOS or a browser refuse in a file's name.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f<>:"/\\|?*\u2028\u2029]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      // A name can't end in a dot or a space on Windows, nor start with a dot (a hidden file).
      .replace(/^[.\s]+|[.\s]+$/g, "");
  // Cut by characters, not UTF-16 units, so an emoji at the cut isn't split in half.
  const name = Array.from(tidied).slice(0, MAX_FILE_NAME).join("").trim() || "Untitled document";
  return `${name}.${extension}`;
}

/**
 * The Content-Disposition for a download named `fileName`: an ASCII fallback and the name itself in UTF-8
 * (RFC 6266 and 5987), so "Smith v. Jones — draft (2).docx" keeps its dash.
 */
export function attachmentHeader(fileName: string): string {
  const kept = fileName.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
  // A title with no ASCII at all keeps only its extension: name it "document" then.
  const ascii = /^(\.[a-z0-9]+)?$/.test(kept) ? `document${kept}` : kept;
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** The longest Word file Open > Upload takes. */
export const MAX_WORD_UPLOAD_BYTES = 20 * 1024 * 1024;

/**
 * The most a Word file sends to the server once the browser has taken its pictures out (Docs doesn't bring them
 * in): a hosted function takes at most 4.5 MB in a request.
 */
export const MAX_WORD_SEND_BYTES = 4 * 1024 * 1024;

/** What a Word file is called by its type, as browsers send it. */
export const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Why a file can't be opened as a Word document, before it's sent: null when it can be tried. */
export function wordUploadProblem(file: { name: string; size: number; type?: string }): string | null {
  if (!/\.docx$/i.test(file.name.trim()))
    return /\.doc$/i.test(file.name.trim())
      ? "That's an older Word file (.doc). Save it as .docx in Word, then upload it."
      : "Only Word files (.docx) can be opened here.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_WORD_UPLOAD_BYTES) return "That file is over 20 MB, the most Docs opens.";
  return null;
}

/** A new document's title from the Word file it's made from: its name without the extension. */
export function titleFromFileName(name: string): string {
  const base = name.replace(/^.*[\\/]/, "").replace(/\.docx$/i, "").replace(/\s+/g, " ").trim();
  return base.slice(0, 200) || "Untitled document";
}
