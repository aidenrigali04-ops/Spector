import { Extension } from "@tiptap/core";

/*
 * Line spacing, as Google Docs' "Line & paragraph spacing": a property of the paragraph, not of the
 * letters. Tiptap's own LineHeight sits on text-style marks (a span's line height), which can't make
 * a paragraph's lines closer than its own default, so it's this instead: `lineHeight` on paragraphs
 * and headings, a plain number as CSS takes it ("1.15"). No value is the page's own spacing (1.5).
 */

/** Google Docs' choices: Single, 1.15, 1.5 and Double. */
export const LINE_SPACINGS = ["1", "1.15", "1.5", "2"] as const;
export type LineSpacing = (typeof LINE_SPACINGS)[number];

/** The page's spacing when a paragraph sets none. */
export const DEFAULT_LINE_SPACING: LineSpacing = "1.5";

/** A stored spacing, if it's a plain number between a half and four lines; anything else is none. */
export function lineSpacingOf(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return n >= 0.5 && n <= 4 ? text : null;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    lineSpacing: {
      /** Sets the line spacing of the paragraphs and headings in the selection. */
      setLineSpacing: (spacing: string) => ReturnType;
      /** Back to the page's own spacing. */
      unsetLineSpacing: () => ReturnType;
    };
  }
}

export const LineSpacingExtension = Extension.create<{ types: string[] }>({
  name: "lineSpacing",

  addOptions() {
    return { types: ["paragraph", "heading"] };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element) => lineSpacingOf(element.style.lineHeight),
            renderHTML: (attributes) => {
              const spacing = lineSpacingOf(attributes.lineHeight);
              return spacing ? { style: `line-height: ${spacing}` } : {};
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setLineSpacing:
        (spacing) =>
        ({ commands }) => {
          const value = lineSpacingOf(spacing);
          if (!value) return false;
          return this.options.types
            .map((type) => commands.updateAttributes(type, { lineHeight: value }))
            .some(Boolean);
        },
      unsetLineSpacing:
        () =>
        ({ commands }) =>
          this.options.types
            .map((type) => commands.resetAttributes(type, "lineHeight"))
            .some(Boolean),
    };
  },
});
