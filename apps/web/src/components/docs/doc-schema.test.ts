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
  it("is the one DOC_SCHEMA says: adding a node, a mark, an attribute or a setting raises it", () => {
    const schema = getSchema([
      ...DOC_EXTENSIONS,
      Indent,
      DocChips({ onOpen: () => undefined, items: () => [], render: () => ({}) }),
    ]);
    // Each node's and mark's attributes too: a new one is something an older tab would drop as well.
    const attrs = (types: Record<string, { spec: { attrs?: Record<string, unknown> | null } }>) =>
      Object.fromEntries(
        Object.keys(types)
          .sort()
          .map((name) => [name, Object.keys(types[name]!.spec.attrs ?? {}).sort()]),
      );
    expect({
      schema: DOC_SCHEMA,
      nodes: attrs(schema.nodes),
      marks: attrs(schema.marks),
      settings: Object.keys(DOC_ATTRIBUTES).sort(),
    }).toMatchInlineSnapshot(`
      {
        "marks": {
          "bold": [],
          "code": [],
          "deletion": [
            "by",
            "id",
            "name",
          ],
          "highlight": [
            "color",
          ],
          "insertion": [
            "by",
            "id",
            "name",
          ],
          "italic": [],
          "link": [
            "class",
            "href",
            "rel",
            "target",
            "title",
          ],
          "modification": [
            "attrName",
            "by",
            "id",
            "name",
            "newValue",
            "previousValue",
            "type",
          ],
          "strike": [],
          "subscript": [],
          "superscript": [],
          "textStyle": [
            "color",
            "fontFamily",
            "fontSize",
          ],
          "underline": [],
        },
        "nodes": {
          "blockquote": [],
          "bulletList": [],
          "codeBlock": [
            "language",
          ],
          "doc": [
            "differentFirstPage",
            "firstFooter",
            "firstHeader",
            "footer",
            "header",
            "headingNumbering",
            "styles",
          ],
          "footnote": [],
          "hardBreak": [],
          "heading": [
            "indentFirstLine",
            "indentLeft",
            "indentRight",
            "level",
            "lineHeight",
            "textAlign",
          ],
          "horizontalRule": [],
          "image": [
            "alt",
            "height",
            "imageId",
            "width",
          ],
          "listItem": [],
          "mention": [
            "date",
            "id",
            "kind",
            "label",
          ],
          "mergeField": [
            "key",
          ],
          "orderedList": [
            "continues",
            "scheme",
            "start",
            "type",
          ],
          "pageBreak": [],
          "paragraph": [
            "indentFirstLine",
            "indentLeft",
            "indentRight",
            "lineHeight",
            "namedStyle",
            "textAlign",
          ],
          "table": [],
          "tableCell": [
            "align",
            "colspan",
            "colwidth",
            "rowspan",
          ],
          "tableHeader": [
            "align",
            "colspan",
            "colwidth",
            "rowspan",
          ],
          "tableOfContents": [
            "style",
          ],
          "tableRow": [],
          "taskItem": [
            "checked",
          ],
          "taskList": [],
          "text": [],
        },
        "schema": 6,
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
