import "server-only";
import { recordVariables, type VariableValues } from "@spector/core/agreements";
import { bodyText, draftedLeft, fillMergeFields, mergeFieldsIn, withoutDrafted, type DocJSON } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import { row } from "@/server/sql";

/*
 * Merge fields filled from the record (Slice 6a): a document made from a template has the fields the client, the
 * matter, the firm and the lawyer fill replaced by their values, the rest left as fields for the writer. The
 * values are the Agreements' (recordVariables), read as createAgreementOn reads them: the same key means the same
 * value in a letter and in an agreement. Every read is the signed-in person's, so a wall hides what it hides.
 */

export interface MergeReader {
  id: string;
  firm: { id: string; name: string; timezone: string };
}

/** The record's values for a document filed under `clientId` (and `matterId`), as of `today`. */
export async function mergeValuesOn(
  q: Queryable,
  reader: MergeReader,
  clientId: string,
  matterId: string | null,
  today = new Date(),
): Promise<VariableValues> {
  const client = await row<{ name: string; address: string | null; responsible_id: string | null }>(
    q,
    "select name, address, responsible_id from public.clients where workspace_id = $1 and id = $2 and deleted_at is null",
    [reader.firm.id, clientId],
  );
  const matter = matterId
    ? await row<{ number: string; name: string; lead_id: string | null }>(
        q,
        "select number, name, lead_id from public.matters where workspace_id = $1 and id = $2 and deleted_at is null",
        [reader.firm.id, matterId],
      )
    : null;
  // The client's first contact with an email, as an agreement's signer is chosen.
  const contact = await row<{ name: string; email: string }>(
    q,
    `select trim(first_name || coalesce(' ' || last_name, '')) as name, email from public.people
     where workspace_id = $1 and client_id = $2 and deleted_at is null and email is not null
     order by created_at, id limit 1`,
    [reader.firm.id, clientId],
  );
  // The lawyer who leads it: the matter's, else the client's.
  const lawyerId = matter?.lead_id ?? client?.responsible_id ?? null;
  const lawyer = lawyerId
    ? await row<{ name: string; email: string | null }>(
        q,
        "select coalesce(nullif(display_name, ''), email) as name, email from public.profiles where id = $1",
        [lawyerId],
      )
    : null;
  return recordVariables({
    clientName: client?.name ?? "",
    clientAddress: client?.address,
    contactName: contact?.name,
    contactEmail: contact?.email,
    matterName: matter?.name,
    matterNumber: matter?.number,
    firmName: reader.firm.name,
    lawyerName: lawyer?.name,
    lawyerEmail: lawyer?.email,
    today,
    timeZone: reader.firm.timezone,
  });
}

/**
 * Fills a new document's merge fields from its client and matter, as its first save. `missing`: the fields left
 * for the writer, each once, by name. What Spector wrote in the template was read when it was approved, so nothing here
 * is marked unread. A document with neither is left alone.
 */
export async function fillNewDocument(q: Queryable, reader: MergeReader, docId: string): Promise<{ missing: string[] }> {
  const doc = await row<{ content: DocJSON; revision: number; client_id: string; matter_id: string | null }>(
    q,
    "select content, revision, client_id, matter_id from public.documents where id = $1",
    [docId],
  );
  const marked = doc ? draftedLeft(doc.content).paragraphs > 0 : false;
  if (!doc || (mergeFieldsIn(doc.content).length === 0 && !marked)) return { missing: [] };
  const values = await mergeValuesOn(q, reader, doc.client_id, doc.matter_id);
  const { content, missing } = fillMergeFields(marked ? withoutDrafted(doc.content) : doc.content, values);
  if (marked || missing.length < mergeFieldsIn(doc.content).length)
    await q.query("select public.document_save($1, $2, $3::jsonb, $4)", [
      docId,
      doc.revision,
      JSON.stringify(content),
      bodyText(content),
    ]);
  return { missing };
}
