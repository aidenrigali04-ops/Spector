import type { DocJSON } from "./build";
import { TABLE_OF_CONTENTS } from "./contents";
import { FOOTNOTE } from "./footnotes";
import { IMAGE } from "./images";
import { MERGE_FIELD } from "./merge-fields";
import { SUGGESTION_MARKS } from "./suggestions";

/*
 * The document schema this build knows, as one number. An editor can only show and save the nodes, marks and
 * document settings it was built with: a tab left open from before one of them existed would save the document
 * without it, and the text in it would be gone. So every save says the number its build knows, and the server
 * refuses one that says less than its own, or nothing (the builds from before this number), without writing
 * (apps/web/src/server/docs/save.ts). Text kept in the browser carries it too.
 *
 * Raise it by one in every change that adds a node, a mark or a document setting
 * (apps/web/src/components/docs/doc-schema.test.ts lists them all beside this number, and fails until it's raised).
 */
export const DOC_SCHEMA = 6;

/** What each number brought, as a person calls it: what a build that knows an older one can't show. */
const BROUGHT: readonly { schema: number; types: readonly string[]; called: string }[] = [
  { schema: 2, types: [FOOTNOTE], called: "footnotes" },
  { schema: 3, types: [TABLE_OF_CONTENTS], called: "tables of contents" },
  { schema: 4, types: [IMAGE], called: "images" },
  // Marks, on text or on a whole paragraph.
  { schema: 5, types: SUGGESTION_MARKS, called: "suggestions" },
  { schema: 6, types: [MERGE_FIELD], called: "merge fields" },
];

/** Whether the document has a node, or a mark on text or on a node, of one of these types. */
const holds = (node: DocJSON, types: readonly string[]): boolean =>
  (node.type !== undefined && types.includes(node.type)) ||
  (node.marks?.some((mark) => types.includes(mark.type)) ?? false) ||
  (node.content?.some((child) => holds(child, types)) ?? false);

/**
 * What this document holds that a build knowing only `schema` (none for the builds before the number) can't: text
 * kept by such a build was never going to have it, so putting that text back takes it out.
 */
export const addedSince = (schema: number | undefined, content: DocJSON): string[] =>
  BROUGHT.filter((b) => b.schema > (schema ?? 0) && holds(content, b.types)).map((b) => b.called);
