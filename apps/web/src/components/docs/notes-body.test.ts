// @vitest-environment jsdom
import { MEETING_TEMPLATES, templateBlocks } from "@spector/core/meetings";
import { getSchema } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { NOTES_EXTENSIONS } from "./notes-body";

/*
 * Meeting notes' editor (redesign R2) borrows Docs' body kit. A schema that can't be built throws in the browser and
 * takes the whole meeting page down, so this builds it here, and checks that every template it offers fits it.
 */
describe("the notes schema", () => {
  const schema = getSchema(NOTES_EXTENSIONS);

  it("builds, with checklists and highlights beside Docs' body", () => {
    expect(Object.keys(schema.nodes)).toEqual(expect.arrayContaining(["doc", "heading", "bulletList", "taskList", "taskItem"]));
    expect(Object.keys(schema.marks)).toEqual(expect.arrayContaining(["bold", "link", "highlight"]));
    expect(schema.nodes.codeBlock).toBeUndefined();
  });

  it("holds each template's blocks", () => {
    for (const template of MEETING_TEMPLATES) {
      expect(() => schema.nodeFromJSON({ type: "doc", content: templateBlocks(template) as never }).check()).not.toThrow();
    }
  });
});
