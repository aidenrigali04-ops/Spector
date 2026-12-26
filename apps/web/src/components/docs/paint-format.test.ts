// @vitest-environment jsdom
import { doc, para, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { acceptAllSuggestions, rejectAllSuggestions, setSuggesting, Suggesting } from "./extensions/suggestions";

/* Copy and Paste formatting beside suggestions: what somebody suggested isn't formatting, so it's neither copied nor taken away. */

let editor: Editor | null = null;
const open = (content: DocJSON) =>
  (editor = new Editor({ extensions: [...DOC_EXTENSIONS, Suggesting.configure({ author: () => ({ id: "00000000-0000-4000-8000-00000000000d", name: "Dana Okafor" }) })], content }));
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const by = { id: "s.mb0000.aaaaaa", by: "00000000-0000-4000-8000-000000000005", name: "Sam Reyes" };
const marked = (text: string, ...types: string[]) => ({ type: "text", text, marks: types.map((type) => ({ type, ...(type === "bold" ? {} : { attrs: by }) })) });
function select(e: Editor, words: string) {
  let from = -1;
  e.state.doc.descendants((node, pos) => {
    const i = node.text?.indexOf(words) ?? -1;
    if (from < 0 && i >= 0) from = pos + i;
  });
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, from + words.length)));
}
const text = (e: Editor) => e.state.doc.textContent.replaceAll("\u200B", "");

describe("Paste formatting beside suggestions", () => {
  it("copies a suggested word's bold, and not that it's suggested", () => {
    const e = open(doc(para("The ", marked("new", "bold", "insertion"), " words.")));
    select(e, "new");
    e.commands.copyFormat();
    select(e, "words");
    e.commands.pasteFormat();
    expect(JSON.stringify(e.getJSON())).toContain('{"type":"text","marks":[{"type":"bold"}],"text":"words"}');
    rejectAllSuggestions(e);
    expect(text(e)).toBe("The  words.");
  });

  it("leaves a word somebody suggested taking out struck", () => {
    for (const suggesting of [false, true]) {
      const e = open(doc(para(marked("Bold", "bold"), " and ", marked("struck", "deletion"), " here.")));
      setSuggesting(e, suggesting);
      select(e, "Bold");
      e.commands.copyFormat();
      select(e, "struck");
      e.commands.pasteFormat();
      acceptAllSuggestions(e);
      expect([suggesting, text(e)]).toEqual([suggesting, "Bold and  here."]);
      e.destroy();
    }
  });
});
