/* An agreement's body as the editor and the chat change it: checked to the nodes the page draws, and changed in the few ways the chat asks for. */
import { FEE_TABLE, feeRows, feeRowsOf, feeTableLines, feeTableTooLong } from "./fee-table";
import { cleanChoices, DEFAULT_CHOICES, FIELD_KINDS, fieldsIn, type FieldKind } from "./fields";
import { markupToDoc, walk, type PMDoc, type PMMark, type PMNode } from "./markup";
import { inStyle, spotAfter, textEnd } from "./sections";
import { VARIABLE_KEY } from "./variables";

/** The most a body may weigh as JSON: a long engagement letter is a few tens of kilobytes. */
export const MAX_BODY_BYTES = 512_000;

/** A party's key, as a template names it ("client", "party_a", "firm"). */
export const ROLE_KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** A party made for a signer who isn't one the text names: "signer_3". They're called by their name, never by it. */
export const isOwnParty = (role: string) => /^signer_\d+$/.test(role);

/** The next one, given the parties already signed for. The same signer taken off and added again gets theirs back. */
export function ownParty(taken: readonly string[]): string {
  let n = taken.filter((role) => !isOwnParty(role)).length + 1;
  while (taken.includes(`signer_${n}`)) n += 1;
  return `signer_${n}`;
}

/** Whether a party is the client: "client", or a second one, "client_2". A guarantor or the other side isn't, whoever they sign beside. */
export const signsAsClient = (role: string | null): boolean => role !== null && /^client(_[0-9]+)?$/.test(role);

const FIELD_ID = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const BLOCKS = new Set(["paragraph", "heading", "bulletList", "orderedList", "listItem"]);
const MARKS = new Set(["bold", "italic", "underline"]);

export type BodyCheck = { ok: true; doc: PMDoc } | { ok: false; reason: string };

/**
 * A body from the editor or the chat, checked and tidied: only the nodes and marks the page draws, with only their
 * own attributes; every field's id unique (a pasted field gets a new one) and its party a role key. A dropdown
 * keeps its choices, tidied (`cleanChoices`); no other kind has any.
 */
export function checkAgreementBody(input: unknown): BodyCheck {
  let size: number;
  try {
    size = JSON.stringify(input)?.length ?? 0;
  } catch {
    return { ok: false, reason: "The body isn't a document." };
  }
  if (size > MAX_BODY_BYTES) return { ok: false, reason: "The agreement is too long." };
  if (!isNode(input) || input.type !== "doc" || !Array.isArray(input.content)) return { ok: false, reason: "The body isn't a document." };

  const ids = new Set<string>();
  const counts = new Map<string, number>();
  let problem: string | null = null;

  const fieldId = (kind: string, role: string, wanted: unknown) => {
    if (typeof wanted === "string" && FIELD_ID.test(wanted) && !ids.has(wanted)) {
      ids.add(wanted);
      return wanted;
    }
    const base = `${kind}-${role}`;
    let n = counts.get(base) ?? 1;
    while (ids.has(`${base}-${n}`)) n += 1;
    counts.set(base, n + 1);
    ids.add(`${base}-${n}`);
    return `${base}-${n}`;
  };

  const node = (n: unknown, top = false): PMNode | null => {
    if (problem) return null;
    if (!isNode(n)) {
      problem = "The body has something that isn't a node.";
      return null;
    }
    const attrs = n.attrs ?? {};
    switch (n.type) {
      case "text": {
        if (typeof n.text !== "string" || n.text.length === 0) return null;
        const marks = (Array.isArray(n.marks) ? n.marks : [])
          .filter((m): m is PMMark => typeof m === "object" && m !== null && MARKS.has((m as PMMark).type))
          .map((m) => ({ type: m.type }));
        return marks.length > 0 ? { type: "text", text: n.text, marks } : { type: "text", text: n.text };
      }
      case "hardBreak":
        return { type: "hardBreak" };
      case "agreementVariable": {
        const key = attrs.key;
        if (typeof key !== "string" || !VARIABLE_KEY.test(key)) {
          problem = `"${String(key)}" isn't a variable name (like Client.Name).`;
          return null;
        }
        return { type: "agreementVariable", attrs: { key } };
      }
      case "agreementField": {
        const kind = attrs.kind;
        const role = attrs.role;
        if (!FIELD_KINDS.includes(kind as FieldKind)) {
          problem = `"${String(kind)}" isn't a kind of field.`;
          return null;
        }
        if (typeof role !== "string" || !ROLE_KEY.test(role)) {
          problem = `"${String(role)}" isn't a party (like client or firm).`;
          return null;
        }
        // Cut by characters, so an emoji at the edge isn't left half a character (which the database refuses).
        const label = typeof attrs.label === "string" && attrs.label.trim() ? Array.from(attrs.label.trim()).slice(0, 80).join("") : null;
        return {
          type: "agreementField",
          attrs: {
            id: fieldId(kind as string, role, attrs.id),
            kind,
            role,
            required: attrs.required !== false,
            label,
            ...(kind === "dropdown" ? { choices: cleanChoices(attrs.choices) } : {}),
          },
        };
      }
      case FEE_TABLE: {
        if (!top) {
          problem = "A fee table goes on its own, not inside a list.";
          return null;
        }
        const rows = feeRows(attrs.rows);
        const tooLong = feeTableTooLong(rows);
        if (tooLong) {
          problem = tooLong;
          return null;
        }
        return rows.length > 0 ? { type: FEE_TABLE, attrs: { rows } } : null;
      }
      default: {
        if (!BLOCKS.has(n.type)) {
          problem = `An agreement can't hold a ${n.type}.`;
          return null;
        }
        const content = (Array.isArray(n.content) ? n.content : []).map((c) => node(c)).filter((c): c is PMNode => c !== null);
        const out: PMNode = { type: n.type };
        if (n.type === "heading") {
          const level = Number(attrs.level);
          out.attrs = { level: level >= 1 && level <= 3 ? Math.trunc(level) : 2 };
        } else if (n.type === "orderedList") {
          const start = Number(attrs.start);
          out.attrs = { start: Number.isInteger(start) && start > 0 ? start : 1 };
        }
        if (content.length > 0) out.content = content;
        return out;
      }
    }
  };

  const content = input.content.map((c) => node(c, true)).filter((c): c is PMNode => c !== null);
  if (problem) return { ok: false, reason: problem };
  return { ok: true, doc: { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] } };
}

function isNode(n: unknown): n is PMNode {
  return typeof n === "object" && n !== null && typeof (n as PMNode).type === "string";
}

/** A block's text, variables as their names: what "after the paragraph that says…" matches. */
export function blockText(n: PMNode): string {
  let out = "";
  for (const c of walk({ type: "doc", content: [n] })) {
    if (c.type === "text") out += c.text ?? "";
    else if (c.type === "agreementVariable") out += String(c.attrs?.key ?? "");
    else if (c.type === FEE_TABLE) out += feeTableLines(feeRowsOf(c)).join("\n");
  }
  return out;
}

/** The index of the first top-level block whose text has `text` (case ignored), or -1. */
export function findBlock(doc: PMDoc, text: string): number {
  const want = text.trim().toLowerCase();
  if (!want) return -1;
  return doc.content.findIndex((b) => blockText(b).toLowerCase().includes(want));
}

/**
 * Where blocks go: after the block that says `after` (past its section, when they bring a heading of their own), or
 * with nothing said, after the agreement's last words and before its signatures. Something to sign goes last.
 */
function placeFor(doc: PMDoc, blocks: PMNode[], after: string | undefined): number | null {
  if (after) {
    const at = findBlock(doc, after);
    return at < 0 ? null : spotAfter(doc, blocks, at);
  }
  return fieldsIn({ type: "doc", content: blocks }).some((f) => f.kind === "signature") ? doc.content.length : textEnd(doc);
}

/** How many times a body's text holds `find`, counting only what one run of text holds whole (a variable or a field splits a run). */
export function timesInBody(doc: PMDoc, find: string): number {
  if (find === "") return 0;
  let times = 0;
  for (const n of walk(doc)) if (typeof n.text === "string") times += n.text.split(find).length - 1;
  return times;
}

/**
 * A body with `find` replaced by `replace`, where one run of text holds it and it is there once. Its formatting
 * stays: only that run's words change. Null when the words aren't there once in one run.
 */
export function replaceInBody(doc: PMDoc, find: string, replace: string): PMDoc | null {
  if (timesInBody(doc, find) !== 1) return null;
  const swap = (nodes: PMNode[]): PMNode[] =>
    nodes.flatMap((n): PMNode[] => {
      if (typeof n.text === "string" && n.text.includes(find)) {
        const text = n.text.replace(find, () => replace);
        return text === "" ? [] : [{ ...n, text }];
      }
      return n.content ? [{ ...n, content: swap(n.content) }] : [n];
    });
  return { type: "doc", content: swap(doc.content) };
}

/** Markup (as templates are written) added to a body, where `placeFor` puts it. */
export function insertMarkup(doc: PMDoc, markup: string, after?: string): { doc: PMDoc; found: boolean } {
  const blocks = markupToDoc(markup).content;
  const at = placeFor(doc, blocks, after);
  if (at === null) return { doc, found: false };
  const content = [...doc.content];
  content.splice(at, 0, ...inStyle(doc, blocks));
  return { doc: { type: "doc", content }, found: true };
}

/**
 * Another document's blocks (a clause from the library) added to a body, where `placeFor` puts them. Its fields get
 * ids of their own where they'd repeat one already there.
 */
export function insertDoc(doc: PMDoc, insert: PMDoc, after?: string): { doc: PMDoc; found: boolean; problem?: string } {
  const at = placeFor(doc, insert.content, after);
  if (at === null) return { doc, found: false };
  const content = [...doc.content];
  content.splice(at, 0, ...inStyle(doc, insert.content));
  const checked = checkAgreementBody({ type: "doc", content });
  // Text the page couldn't draw (too long, say) leaves the document as it was, saying why.
  return checked.ok ? { doc: checked.doc, found: true } : { doc, found: true, problem: checked.reason };
}

/** A field on its own line, for a party: after the block that says `after`, or at the end. */
export function insertField(
  doc: PMDoc,
  field: { kind: FieldKind; role: string; label?: string | null; required?: boolean; choices?: string[] | null },
  after?: string,
): { doc: PMDoc; found: boolean } {
  const at = after ? findBlock(doc, after) : -1;
  if (after && at < 0) return { doc, found: false };
  const line: PMNode = {
    type: "paragraph",
    content: [
      ...(field.label ? [{ type: "text", text: `${field.label}: ` }] : []),
      {
        type: "agreementField",
        attrs: {
          id: null,
          kind: field.kind,
          role: field.role,
          required: field.required ?? field.kind !== "checkbox",
          label: field.label ?? null,
          // A dropdown placed without choices offers the two a new one starts with.
          ...(field.kind === "dropdown" ? { choices: cleanChoices(field.choices) ?? [...DEFAULT_CHOICES] } : {}),
        },
      },
    ],
  };
  const content = [...doc.content];
  content.splice(at < 0 ? content.length : at + 1, 0, line);
  // The check gives the new field its id, next after the party's others of its kind.
  const checked = checkAgreementBody({ type: "doc", content });
  return { doc: checked.ok ? checked.doc : doc, found: true };
}
