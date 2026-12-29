import { DRAFTED, draftedOf } from "@spector/core/docs";
import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { MapResult } from "@tiptap/pm/transform";
import { putInAnew } from "../put-in-anew";
import { asItIs } from "./suggestions";

/*
 * What Spector wrote and nobody has read yet (Slice 8, Task 40): a paragraph's `drafted` lists what in it to check, or
 * is empty when there's nothing, and is null for a person's own. It's the paragraph's and not a suggestion: the text
 * stands, and the rule beside it says it's still to be read. It goes when someone changes the paragraph's words or
 * keeps it (../drafted.ts).
 */

export interface DraftedBlock {
  pos: number;
  size: number;
  /** What in it to check. */
  checks: string[];
}

const draftedKey = new PluginKey<DraftedBlock[]>("drafted");

/** Every marked paragraph, in order; one with nothing in it too, so that what's then typed there is a person's. */
const read = (doc: PMNode): DraftedBlock[] => {
  const out: DraftedBlock[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const checks = draftedOf(node.attrs[DRAFTED]);
    if (checks) out.push({ pos, size: node.nodeSize, checks });
    return false;
  });
  return out;
};

/** Every paragraph with something in it that's still to be read, in order. */
export const draftedIn = (state: EditorState): DraftedBlock[] => (draftedKey.getState(state) ?? []).filter((b) => b.size > 2);

/** A paragraph's words, a chip or an image in it standing for itself. How they look isn't counted. */
const wordsOf = (node: PMNode) => node.textBetween(0, node.content.size, "", "\uFFFC");

/**
 * Takes the mark off each paragraph whose words these edits changed. Undo brings both back, and a newer save or an older
 * version put in has its own marks.
 */
function readByEditing(trs: readonly Transaction[], before: EditorState, state: EditorState): Transaction | null {
  const was = draftedKey.getState(before) ?? [];
  if (!was.length || trs.some((tr) => tr.getMeta("history$") || putInAnew(tr))) return null;
  const tr = state.tr;
  for (const { pos } of was) {
    // Its own start, and not the end of what was put in before it. One taken out, or put in anew, has nothing to take off.
    let at: number | null = pos;
    for (const { mapping } of trs) {
      if (at === null) break;
      const to: MapResult = mapping.mapResult(at, 1);
      at = to.deletedAfter ? null : to.pos;
    }
    const node = at === null ? null : state.doc.nodeAt(at);
    if (at === null || !node?.isTextblock || !draftedOf(node.attrs[DRAFTED])) continue;
    if (wordsOf(node) !== wordsOf(before.doc.nodeAt(pos)!)) tr.setNodeAttribute(at, DRAFTED, null);
  }
  return tr.steps.length ? asItIs(tr) : null;
}

export const Drafted = Extension.create({
  name: "drafted",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          [DRAFTED]: {
            default: null,
            // What's typed after it is a person's.
            keepOnSplit: false,
            parseHTML: (element) => {
              try {
                return draftedOf(JSON.parse(element.getAttribute("data-drafted") ?? "null"));
              } catch {
                return null;
              }
            },
            renderHTML: (attributes) => {
              const checks = draftedOf(attributes[DRAFTED]);
              return checks ? { "data-drafted": JSON.stringify(checks) } : {};
            },
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<DraftedBlock[]>({
        key: draftedKey,
        state: {
          init: (_config, state) => read(state.doc),
          apply: (tr, value) => (tr.docChanged ? read(tr.doc) : value),
        },
        appendTransaction: (trs, before, state) => (trs.some((tr) => tr.docChanged) ? readByEditing(trs, before, state) : null),
      }),
    ];
  },
});
