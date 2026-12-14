import type { DocJSON } from "./build";
import { headingLevelOf, numberDocument, parseScheme } from "./numbering";
import { TEXT_BLOCK_TYPES, inlineText } from "./text";

/*
 * Google Docs' outline and word count, read from a document's content. The outline lists the Title
 * and Heading 1 to 3 in order, each pointing at its block by the block's place among the document's
 * text blocks (paragraphs, headings and code blocks, list items' and quotes' included), so the editor
 * can find it again, and each heading with its number when the document numbers its headings
 * (numbering.ts). The word count counts as Tools > Word count does.
 */

/** 0 is the Title; 1 to 3 are Heading 1 to 3. */
export type OutlineLevel = 0 | 1 | 2 | 3;

export interface OutlineItem {
  level: OutlineLevel;
  /** The heading's words, on one line. */
  text: string;
  /** Which text block it is: its place among the document's text blocks, in order, from 0. */
  index: number;
  /** The heading's number ("1.1"), when the document numbers its headings. */
  label?: string;
}

function levelOf(node: DocJSON): OutlineLevel | null {
  if (node.type === "heading") return headingLevelOf(node.attrs?.level);
  if (node.type === "paragraph" && node.attrs?.namedStyle === "title") return 0;
  return null;
}

/**
 * The document's Title and headings, in order. A heading with no words isn't listed, though it's
 * numbered.
 */
export function outlineOf(content: DocJSON): OutlineItem[] {
  const items: OutlineItem[] = [];
  // Each heading's number, in document order: the outline meets the headings in the same order.
  const labels = parseScheme(content.attrs?.headingNumbering)
    ? numberDocument(content)
        .filter((block) => block.kind === "heading")
        .map((block) => block.label)
    : [];
  let heading = 0;
  let index = 0;
  const visit = (node: DocJSON) => {
    if (!TEXT_BLOCK_TYPES.has(node.type ?? "")) {
      for (const child of node.content ?? []) visit(child);
      return;
    }
    const level = levelOf(node);
    if (level !== null) {
      const label = node.type === "heading" ? labels[heading++] : undefined;
      const text = inlineText(node).replace(/\s+/g, " ").trim();
      if (text) items.push(label ? { level, text, index, label } : { level, text, index });
    }
    index++;
  };
  visit(content);
  return items;
}

export interface WordCount {
  words: number;
  /** Every character but the breaks between lines: spaces count. */
  characters: number;
  /** The same, without spaces. */
  charactersNoSpaces: number;
}

/** Between words: spaces, and an em dash, en dash or horizontal bar. A hyphen joins. */
const WORD = /[^\s–—―]+/gu;
/** A word has a letter or a digit in it: "..." and "§" aren't words. */
const WORDLIKE = /[\p{L}\p{N}]/u;
const SURROGATE_PAIR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;

/** Characters as a person counts them: an emoji (two UTF-16 units) is one. */
const codePoints = (text: string) => text.length - (text.match(SURROGATE_PAIR)?.length ?? 0);

/**
 * Words, characters and characters without spaces, as Google Docs counts them: a hyphenated word or
 * a contraction is one word, a number is a word, an em or en dash between words splits them, and a
 * run of punctuation isn't a word. Line breaks aren't characters.
 */
export function countWords(text: string): WordCount {
  let words = 0;
  for (const [piece] of text.matchAll(WORD)) if (WORDLIKE.test(piece)) words++;
  return {
    words,
    characters: codePoints(text.replace(/[\n\r]/g, "")),
    charactersNoSpaces: codePoints(text.replace(/\s/gu, "")),
  };
}
