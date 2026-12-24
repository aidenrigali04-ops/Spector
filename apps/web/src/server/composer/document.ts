import "server-only";
import { bodyText, type DocJSON } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import type { ComposerDocument, DocumentPart } from "@/lib/smart/load";
import { PART_TITLE_MAX } from "@/lib/smart/sent";
import { UUID } from "@/server/docs/queries";
import { row, tryAsViewer } from "@/server/sql";

/*
 * A document's text for the question it's named in, as the member may read it, with where each of its headings starts
 * so one part can be sent alone. Null for one in the trash, behind a wall or that isn't there: all three read the same.
 */

/** The text block by block, and each heading's part: from it to the next heading of its level or above. */
export function readParts(content: DocJSON): { text: string; parts: DocumentPart[] } {
  let text = "";
  const heads: { title: string; level: number; from: number }[] = [];
  for (const block of content.content ?? []) {
    const said = bodyText({ type: "doc", content: [block] });
    if (!said.trim()) continue;
    if (text) text += "\n";
    if (block.type === "heading") heads.push({ title: said.replace(/\s+/g, " ").trim(), level: Number(block.attrs?.level) || 1, from: text.length });
    text += said;
  }
  const parts = heads.map((h, i) => ({ ...h, to: heads.slice(i + 1).find((next) => next.level <= h.level)?.from ?? text.length }));
  // Two parts of one name can't be told apart by it: the first is kept.
  return { text, parts: parts.filter((p, i) => p.title.length <= PART_TITLE_MAX && parts.findIndex((other) => other.title === p.title) === i).map((p) => ({ ...p, to: Math.max(p.from, p.to) })) };
}

export async function composerDocumentOn(q: Queryable, firmId: string, id: string): Promise<ComposerDocument | null> {
  if (!UUID.test(id)) return null;
  const d = await row<{ id: string; title: string; content: DocJSON }>(q, "select id, title, content from public.documents where workspace_id = $1 and id = $2 and deleted_at is null", [firmId, id]);
  if (!d) return null;
  const { text, parts } = readParts(d.content);
  return { id: d.id, title: d.title || "Untitled document", text, words: text.split(/\s+/).filter(Boolean).length, parts };
}

export const composerDocument = (id: string) => tryAsViewer((q, viewer) => composerDocumentOn(q, viewer.firm.id, id));
