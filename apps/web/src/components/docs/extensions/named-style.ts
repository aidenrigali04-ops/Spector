import { Extension } from "@tiptap/core";

/*
 * Google Docs' Title and Subtitle styles. They're paragraphs set large (Title) or muted (Subtitle),
 * not headings, so the document keeps one outline of Heading 1 to 3 under the title bar's own
 * heading: `namedStyle` on a paragraph ("title" | "subtitle"), as Google Docs' namedStyleType. The
 * outline (Task 10) reads a Title as its level 0. Enter at the end of one starts Normal text, as
 * after a heading.
 */

export const PARAGRAPH_STYLES = ["title", "subtitle"] as const;
export type ParagraphStyle = (typeof PARAGRAPH_STYLES)[number];

export function paragraphStyleOf(value: unknown): ParagraphStyle | null {
  return (PARAGRAPH_STYLES as readonly unknown[]).includes(value)
    ? (value as ParagraphStyle)
    : null;
}

export const NamedStyle = Extension.create({
  name: "namedStyle",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph"],
        attributes: {
          namedStyle: {
            default: null,
            keepOnSplit: false,
            parseHTML: (element) => paragraphStyleOf(element.getAttribute("data-named-style")),
            renderHTML: (attributes) => {
              const style = paragraphStyleOf(attributes.namedStyle);
              return style ? { "data-named-style": style } : {};
            },
          },
        },
      },
    ];
  },
});
