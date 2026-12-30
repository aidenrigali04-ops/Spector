import "server-only";
import { datesToSort, datesUnsorted, tablePagesRead, type CalendarDatesInput } from "@spector/brain";
import { DOCUMENT_DATES_MAX, documentDates, type OrderDatesRead } from "@spector/core";
import type { Queryable } from "@spector/db";
import { pagesToFillFromOn } from "@/server/review-tables/suggestions";
import { row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { matterOrdersOn } from "./orders";

/*
 * The dates in one of a matter's documents, for an amended order (Calendar's AI, part 2). All of it is read as the
 * person asking: the matter, the document's pages and what's on the calendar.
 */

export interface MatterDocument {
  id: string;
  name: string;
}

/** The matter's documents that are read to their end, the newest first. */
export const matterDocumentsOn = (q: Queryable, firmId: string, matterId: string): Promise<MatterDocument[]> =>
  rows<MatterDocument>(
    q,
    `select id::text as id, name from public.evidence_files
     where matter_id = $1 and workspace_id = $2 and status = 'ready' and removed_at is null
     order by created_at desc, name limit 200`,
    [matterId, firmId],
  );

export interface DatesToSort {
  clientId: string;
  input: CalendarDatesInput;
  /** What's said of the reading itself, whoever sorts the dates. */
  read: Omit<OrderDatesRead, "dates" | "unsorted">;
  /** The dates as they are when Spector isn't asked. */
  unsorted: OrderDatesRead["dates"];
  /** Whether there's anything to ask it. */
  ask: boolean;
}

/** Finds the dates in a document of the matter. "gone": the matter or the document can't be read. "no_text": none of its pages has words to read. */
export async function datesToSortOn(q: Queryable, viewer: Viewer, matterId: string, fileId: string, today: string): Promise<DatesToSort | "gone" | "no_text"> {
  const document = await row<MatterDocument & { clientId: string }>(
    q,
    `select f.id::text as id, f.name, m.client_id::text as "clientId"
     from public.evidence_files f join public.matters m on m.id = f.matter_id and m.deleted_at is null
     where f.id = $1 and f.matter_id = $2 and f.workspace_id = $3`,
    [fileId, matterId, viewer.firm.id],
  );
  const [file, orders] = document ? await Promise.all([pagesToFillFromOn(q, viewer.firm.id, fileId), matterOrdersOn(q, viewer, matterId)]) : [null, null];
  if (!document || !file || !orders) return "gone";
  const { given, poor, read, total } = tablePagesRead(file.pages, file.total);
  if (!given.length) return "no_text";
  const all = documentDates(given, today);
  const dates = all.slice(0, DOCUMENT_DATES_MAX);
  const input: CalendarDatesInput = { name: document.name, pages: given, dates, events: orders.movable, today };
  const last = Math.max(...read, ...poor);
  return {
    clientId: document.clientId,
    input,
    read: { more: all.length - dates.length, poor, upTo: file.pages.length < total ? last : null },
    unsorted: datesUnsorted(input),
    ask: datesToSort(input),
  };
}
