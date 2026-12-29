import "server-only";
import type { ClosingCheck, PastClosing } from "@/lib/closing";
import type { MatterStatus } from "@/server/crm/client-record";
import { call, row, tryAsViewer } from "@/server/sql";

/*
 * What a matter's closing page shows (O: Firm operations, slice 5). The database works the checklist out from every
 * product and leaves out what the reader may not open; this only adds whose matter it is.
 */

export interface MatterClosing {
  matter: { id: string; number: string; name: string; status: MatterStatus };
  client: { id: string; name: string };
  /** The day it closed, in the firm's zone. */
  closedOn: string | null;
  /** It was open at some time; a lead turned down never was, and is taken up again by its stage. */
  wasOpen: boolean;
  /** The reader is a lawyer who can open the matter in their own right. */
  mayClose: boolean;
  /** Who a check can be given to; empty for a reader who may not close it. */
  people: { id: string; name: string }[];
  /** Empty unless the matter closes through its checklist: it's open, or was and went back to intake. */
  checks: ClosingCheck[];
  history: PastClosing[];
}

/** The page's data; null for a matter the reader can't open; "not_yet" while the database hasn't got it. */
export async function matterClosing(id: string): Promise<MatterClosing | "not_yet" | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await tryAsViewer(async (q) => {
    const head = await row<{ id: string; number: string; name: string; status: MatterStatus; client_id: string; client_name: string }>(
      q,
      `select m.id, m.number, m.name, m.status::text as status, c.id as client_id, c.name as client_name
       from public.matters m join public.clients c on c.id = m.client_id where m.id = $1 and m.deleted_at is null`,
      [id],
    );
    if (!head) return null;
    const view = await call<Omit<MatterClosing, "matter" | "client"> | null>(q, "public.matter_closing($1)", [id]);
    return view ? { head, view } : null;
  });
  // The page can go live a few minutes before its migration.
  if (error?.code === "42883") return "not_yet";
  if (error) throw new Error(`Couldn't read a matter's closing: ${error.message}`);
  if (!data) return null;
  const { head, view } = data;
  return {
    matter: { id: head.id, number: head.number, name: head.name, status: head.status },
    client: { id: head.client_id, name: head.client_name },
    closedOn: view.closedOn,
    wasOpen: view.wasOpen,
    mayClose: view.mayClose,
    people: view.people,
    checks: view.checks,
    history: view.history,
  };
}
