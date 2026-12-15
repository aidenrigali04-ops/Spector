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
export const DOC_SCHEMA = 1;
