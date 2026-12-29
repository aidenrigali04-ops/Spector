// @vitest-environment jsdom
import { answerBlocks } from "@spector/core/meetings";
import { Editor } from "@tiptap/core";
import { afterEach, expect, it } from "vitest";
import { NOTES_EXTENSIONS } from "@/components/docs/notes-body";
import { addToNote } from "./add-to-note";

/** An answer goes at the end of a note, in the notepad's own editor. */

let editor: Editor;
const open = (content: object | string) => (editor = new Editor({ extensions: NOTES_EXTENSIONS, content }));
afterEach(() => editor.destroy());
const POINT = { text: "The cutoff is March 12.", from: [], unsure: [] };
const BLOCKS = answerBlocks([{ ...POINT, part: "decided" }], null);
const lines = () => editor.getText({ blockSeparator: "\n" }).split("\n").filter(Boolean);

it("is added after what's there, and taken back in one step", () => {
  open("<p>Judge set the cutoff.</p>");
  expect(addToNote(editor, BLOCKS)).toBe("added");
  expect(lines()).toEqual(["Judge set the cutoff.", "Summary by Spector", "Decided", "The cutoff is March 12."]);
  editor.commands.undo();
  expect(lines()).toEqual(["Judge set the cutoff."]);
});

it("starts an empty note without a blank line over it", () => {
  open("");
  expect(addToNote(editor, BLOCKS)).toBe("added");
  expect(editor.getJSON().content![0]).toMatchObject({ type: "heading" });
});

it("isn't added twice, and a different one is", () => {
  open("<p>Judge set the cutoff.</p>");
  addToNote(editor, BLOCKS);
  const was = lines();
  expect(addToNote(editor, BLOCKS)).toBe("there");
  expect(lines()).toEqual(was);
  expect(addToNote(editor, answerBlocks([{ ...POINT, text: "The cutoff is March 15.", part: "decided" }], null))).toBe("added");
});
