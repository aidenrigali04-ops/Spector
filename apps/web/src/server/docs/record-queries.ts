import "server-only";
import { exactTime } from "@spector/core";
import type { Queryable } from "@spector/db";
import { filingLabel } from "@/components/docs/filing";
import { asViewer, row, rows } from "@/server/sql";
import { docsSearchPattern, docTime, UUID, type DocsReader } from "./queries";

/*
 * What a record's Documents section and the ⌘K palette read: live documents only (none from the trash), as the
 * signed-in person sees them, behind the matter walls.
 */

/** The most a record lists, and the palette shows. */
export const RECORD_DOC_LIMIT = 5;

/** One line of a record's Documents section. */
export interface RecordDoc {
  id: string;
  title: string;
  owner: string;
  /** The time today ("10:42 AM"), the date before ("Dec 2"). */
  when: string;
  /** "Dec 2, 2026, 10:42 AM", for a tooltip. */
  exact: string;
}

/** The client a new document on the record is filed under: none when the record or its client was deleted, or can't be seen. */
async function filingClient(
  q: Queryable,
  firm: string,
  kind: "client" | "matter",
  id: string,
): Promise<string | null> {
  let clientId = id;
  if (kind === "matter") {
    const matter = await row<{ client_id: string }>(
      q,
      "select client_id from public.matters where workspace_id = $1 and id = $2 and deleted_at is null",
      [firm, id],
    );
    if (!matter) return null;
    clientId = matter.client_id;
  }
  const client = await row<{ id: string }>(
    q,
    "select id from public.clients where workspace_id = $1 and id = $2 and deleted_at is null",
    [firm, clientId],
  );
  return client?.id ?? null;
}

/**
 * The live documents filed under a client (its matters' included) or on one matter: how many there are, the five
 * last changed, and the client a new one is filed under (nothing new is filed on a deleted record, and the database
 * refuses it too). Empty for an id that isn't one, or a record the reader can't see.
 */
export async function recordDocumentsOn(
  q: Queryable,
  reader: DocsReader,
  kind: "client" | "matter",
  id: string,
): Promise<{ clientId: string | null; count: number; docs: RecordDoc[] }> {
  if (!UUID.test(id)) return { clientId: null, count: 0, docs: [] };
  const firm = reader.firm.id;
  const column = kind === "client" ? "client_id" : "matter_id";
  const list = await rows<{
    id: string;
    title: string | null;
    owner_name: string | null;
    updated_at: string;
    total: number;
  }>(
    q,
    `select id, title, owner_name, updated_at, count(*) over () as total
     from public.document_index
     where workspace_id = $1 and deleted_at is null and ${column} = $2
     order by updated_at desc, id
     limit ${RECORD_DOC_LIMIT}`,
    [firm, id],
  );
  const clientId = await filingClient(q, firm, kind, id);
  const now = new Date();
  const zone = reader.firm.timezone;
  return {
    clientId,
    count: list[0]?.total ?? 0,
    docs: list.map((r) => {
      const at = new Date(r.updated_at);
      return {
        id: r.id,
        title: r.title ?? "",
        owner: r.owner_name ?? "",
        when: docTime(at, now, zone),
        exact: exactTime(at, zone),
      };
    }),
  };
}

export async function recordDocuments(
  kind: "client" | "matter",
  id: string,
): Promise<{ clientId: string | null; count: number; docs: RecordDoc[] }> {
  if (!UUID.test(id)) return { clientId: null, count: 0, docs: [] };
  return asViewer((q, viewer) => recordDocumentsOn(q, viewer, kind, id));
}

/** A document the palette found: its title, and where it's filed. */
export interface PaletteDoc {
  id: string;
  title: string;
  filing: string;
}

/** The live documents whose title or text holds what was typed (case and accent blind), last changed first, at most five. */
export async function searchDocumentsOn(
  q: Queryable,
  reader: DocsReader,
  text: string,
): Promise<PaletteDoc[]> {
  const pattern = docsSearchPattern(text);
  if (!pattern) return [];
  const found = await rows<{
    id: string;
    title: string | null;
    client_id: string;
    client_name: string | null;
    matter_id: string | null;
    matter_number: string | null;
    matter_title: string | null;
  }>(
    q,
    `select id, title, client_id, client_name, matter_id, matter_number, matter_title
     from public.document_index
     where workspace_id = $1 and deleted_at is null and search_text ilike $2
     order by updated_at desc, id
     limit ${RECORD_DOC_LIMIT}`,
    [reader.firm.id, pattern],
  );
  return found.map((r) => ({
    id: r.id,
    title: r.title ?? "",
    filing: filingLabel({
      client: { id: r.client_id, name: r.client_name ?? "" },
      matter: r.matter_id
        ? { id: r.matter_id, number: r.matter_number ?? "", title: r.matter_title ?? "" }
        : null,
    }),
  }));
}

export async function searchDocuments(text: string): Promise<PaletteDoc[]> {
  if (!docsSearchPattern(text)) return [];
  return asViewer((q, viewer) => searchDocumentsOn(q, viewer, text));
}
