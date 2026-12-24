import "server-only";
import type { DocJSON } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import type { ComposerDocument } from "@/lib/smart/load";
import { readParts } from "@/lib/smart/parts";
import { UUID } from "@/server/docs/queries";
import { row, tryAsViewer } from "@/server/sql";

/*
 * A document's text for the question it's named in, as the member may read it, with where each of its headings starts
 * so one part can be sent alone. Null for one in the trash, behind a wall or that isn't there: all three read the same.
 */

export async function composerDocumentOn(q: Queryable, firmId: string, id: string): Promise<ComposerDocument | null> {
  if (!UUID.test(id)) return null;
  const d = await row<{ id: string; title: string; content: DocJSON }>(q, "select id, title, content from public.documents where workspace_id = $1 and id = $2 and deleted_at is null", [firmId, id]);
  if (!d) return null;
  const { text, parts } = readParts(d.content);
  return { id: d.id, title: d.title || "Untitled document", text, words: text.split(/\s+/).filter(Boolean).length, parts };
}

export const composerDocument = (id: string) => tryAsViewer((q, viewer) => composerDocumentOn(q, viewer.firm.id, id));
