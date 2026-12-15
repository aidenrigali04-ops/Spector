// @vitest-environment jsdom
import { DOC_SCHEMA } from "@spector/core/docs";
import { getSchema } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { DOC_ATTRIBUTES } from "./extensions/document";
import { Indent } from "./extensions/indent";
import { DocChips } from "./extensions/mention";

/*
 * What a document can hold, beside the number that says it (DOC_SCHEMA). A tab left open on a build that lacks one
 * of these would save the document without it, so the server refuses saves with a lower number than its own: a
 * change here that doesn't raise the number would let that tab delete what's new.
 */
describe("the document schema", () => {
  it("is the one DOC_SCHEMA says: adding a node, a mark or a setting raises it", () => {
    const schema = getSchema([
      ...DOC_EXTENSIONS,
      Indent,
      DocChips({ onOpen: () => undefined, items: () => [], render: () => ({}) }),
    ]);
    expect({
      schema: DOC_SCHEMA,
      nodes: Object.keys(schema.nodes).sort(),
      marks: Object.keys(schema.marks).sort(),
      settings: Object.keys(DOC_ATTRIBUTES).sort(),
    }).toMatchInlineSnapshot(`
      {
        "marks": [
          "bold",
          "code",
          "highlight",
          "italic",
          "link",
          "strike",
          "subscript",
          "superscript",
          "textStyle",
          "underline",
        ],
        "nodes": [
          "blockquote",
          "bulletList",
          "codeBlock",
          "doc",
          "footnote",
          "hardBreak",
          "heading",
          "horizontalRule",
          "listItem",
          "mention",
          "orderedList",
          "pageBreak",
          "paragraph",
          "table",
          "tableCell",
          "tableHeader",
          "tableRow",
          "taskItem",
          "taskList",
          "text",
        ],
        "schema": 2,
        "settings": [
          "differentFirstPage",
          "firstFooter",
          "firstHeader",
          "footer",
          "header",
          "headingNumbering",
          "styles",
        ],
      }
    `);
  });
});
