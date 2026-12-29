import {
  isEmptyHeaderFooter,
  parseHeaderFooter,
  placePageNumbers,
  type DocJSON,
  type HeaderFooterAttr,
  type HeaderFooterSet,
  type PageNumberPlacement,
} from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { DocAttrStep } from "@tiptap/pm/transform";
import { HEADER_FOOTER_SETTINGS } from "./document";

/*
 * Headers and footers in the editor (Task 16), the document's side. Each is stored as a setting of
 * the document (`doc.attrs.header`…, extensions/document.ts) and edited in place in an editor of its
 * own (header-footer-editor.tsx), which has no history: each change it makes is sent to the document
 * as a doc-attribute step (sendHeaderFooter), so it saves, undoes and goes stale with the text, and
 * ⌘Z in it works the document's history. A change to the document's header from anywhere else (undo,
 * Insert > Page numbers, Remove) goes back to that editor (receiveHeaderFooter).
 */

/** What each is called, on its bar and read aloud. */
export const HEADER_FOOTER_NAMES: Record<HeaderFooterAttr, string> = {
  header: "Header",
  footer: "Footer",
  firstHeader: "First page header",
  firstFooter: "First page footer",
};

const parsed = new WeakMap<object, DocJSON | null>();
const sets = new WeakMap<object, HeaderFooterSet>();

/** A stored header, cleaned: the same object for the same stored value. */
function headerFooterOf(value: unknown): DocJSON | null {
  if (!value || typeof value !== "object") return null;
  let found = parsed.get(value);
  if (found === undefined) {
    found = parseHeaderFooter(value);
    parsed.set(value, found);
  }
  return found;
}

/** The headers and footers in a document's settings (`doc.attrs`): read once for the same settings. */
export function headersOf(attrs: Readonly<Record<string, unknown>>): HeaderFooterSet {
  let set = sets.get(attrs);
  if (!set) {
    set = {
      header: headerFooterOf(attrs.header),
      footer: headerFooterOf(attrs.footer),
      firstHeader: headerFooterOf(attrs.firstHeader),
      firstFooter: headerFooterOf(attrs.firstFooter),
      differentFirstPage: attrs.differentFirstPage === true,
    };
    sets.set(attrs, set);
  }
  return set;
}

/** Insert > Page numbers > a placement: one undo step, or false when the numbers are there already. */
export function placePageNumbersIn(editor: Editor, placement: PageNumberPlacement): boolean {
  const changes = Object.entries(placePageNumbers(headersOf(editor.state.doc.attrs), placement));
  if (!changes.length) return false;
  const { tr } = editor.state;
  for (const [name, value] of changes) tr.setDocAttribute(name, value);
  editor.view.dispatch(tr);
  return true;
}

/** Whether a change is to headers and footers alone, nothing of the text or its other settings. */
export const changesOnlyHeaders = (tr: Transaction): boolean =>
  tr.steps.every((step) => step instanceof DocAttrStep && HEADER_FOOTER_SETTINGS.has(step.attr));

/** A page field at a header's caret (Insert > Page numbers > Page count), the caret after it. */
export function insertPageField(header: Editor, name: "pageNumber" | "pageCount"): boolean {
  const type = header.schema.nodes[name];
  if (!type) return false;
  header.view.dispatch(header.state.tr.replaceSelectionWith(type.create()));
  return true;
}

/** A header's lines as they're read aloud: its page fields by name, whichever page it's on. */
export function headerFooterWords(content: DocJSON): string[] {
  const fields: Record<string, string> = { pageNumber: "[page number]", pageCount: "[page count]" };
  return (content.content ?? [])
    .map((line) =>
      (line.content ?? []).map((node) => fields[node.type ?? ""] ?? node.text ?? "").join(""),
    )
    .filter((line) => line.trim());
}

/* ───────────────────────────── a header's own editor ───────────────────────────── */

/** Changes to a header this close together are one undo step, as typing in the text is (the history's own delay). */
const GROUP_MS = 500;
let groups = 0;
const sent: {
  by: Editor | null;
  attr: string;
  at: number;
  composition: unknown;
  group: string;
} = { by: null, attr: "", at: 0, composition: undefined, group: "" };

/**
 * Sends a header's content to the document, as one doc-attribute step: null when nothing's in it. A
 * step that changes a setting maps no positions, so the history can't tell it's beside the one before
 * and would make each key its own undo step; the keys of one go are marked as one group instead (the
 * history keeps transactions with the same `composition` together, as it does an input method's). An
 * input method's own `composition` is one go however long it takes. Returns what the document now has.
 */
export function sendHeaderFooter(
  main: Editor,
  header: Editor,
  attr: HeaderFooterAttr,
  composition?: unknown,
): DocJSON | null {
  const json = header.state.doc.toJSON() as DocJSON;
  const value = isEmptyHeaderFooter(json) ? null : json;
  // An empty header's empty lines aren't kept, so they aren't a change.
  if (value === null && headerFooterOf(main.state.doc.attrs[attr]) === null) return null;
  const now = Date.now();
  const goesOn =
    now - sent.at <= GROUP_MS || (composition !== undefined && composition === sent.composition);
  if (sent.by !== header || sent.attr !== attr || !goesOn)
    sent.group = `spector:header:${++groups}`;
  Object.assign(sent, { by: header, attr, at: now, composition });
  main.view.dispatch(main.state.tr.setDocAttribute(attr, value).setMeta("composition", sent.group));
  return value;
}

/** On a transaction that brought the document's header into its editor: it isn't sent back. */
export const FROM_DOCUMENT = "spector:header-from-document";

/** Puts the document's header in its editor, the caret where the two last differ. */
export function receiveHeaderFooter(header: Editor, value: unknown): void {
  if (header.isDestroyed) return;
  const content = headerFooterOf(value) ?? { type: "doc", content: [{ type: "paragraph" }] };
  const next: ProseMirrorNode = header.schema.nodeFromJSON(content);
  const { doc, tr } = header.state;
  if (doc.eq(next)) return;
  const end = doc.content.findDiffEnd(next.content)?.b ?? next.content.size;
  const start = doc.content.findDiffStart(next.content) ?? 0;
  tr.replaceWith(0, doc.content.size, next.content);
  const at = Math.min(Math.max(start, end), tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(at), -1));
  // As it is in the document: an address that isn't a link there stays plain text.
  header.view.dispatch(tr.setMeta(FROM_DOCUMENT, true).setMeta("preventAutolink", true));
}
