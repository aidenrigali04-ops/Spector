import "server-only";
import type { Queryable } from "@spector/db";
import { portalAsked, type PortalAsked } from "@/server/portal/asks";
import { asViewer, rows as allRows, row as oneRow } from "@/server/sql";

/*
 * M1 Slice 8: status and follow-through. What the matter's status pane answers, what the firm is waiting
 * for, what it promised each client, and what it told them. Everything is read as the signed-in member, so
 * walls decide it: a count never includes a row its reader can't open.
 */

export type UpdateStatus = "draft" | "held" | "sent" | "delivered" | "failed";
export type UpdateChannel = "email" | "letter" | "portal" | "text" | "other";
export type WaitingState = "open" | "partly" | "satisfied" | "cancelled";
export type PartReview = "pending" | "accepted" | "returned";
export type PromiseStatus = "open" | "kept" | "missed";

export interface MatterStatus {
  /** The newest note, call, meeting, finished task, stage move, delivered update or received part. */
  lastChange: { at: string; kind: string; ref: string; label: string; by: string | null } | null;
  waitingOpen: number;
  waitingPartly: number;
  /** Parts received and waiting for an attorney to accept or send back. */
  reviewParts: number;
  /** Updates held for an attorney's approval. */
  reviewUpdates: number;
  nextTask: { id: string; title: string; dueAt: string | null; assigneeId: string } | null;
  /** A connected call or a delivered update, on the matter or the whole client. Null reads "Unknown". */
  lastContact: { at: string; kind: "call" | "update" | "release"; ref: string } | null;
}

export interface WaitingPart {
  id: string;
  label: string;
  receivedAt: string | null;
  receivedNote: string | null;
  review: PartReview;
  reviewNote: string | null;
  /** What someone at the client was last asked for it, in the portal (Phase 3, Slice 4). */
  asked: PortalAsked | null;
}

export interface WaitingItem {
  id: string;
  matter: { id: string; name: string; number: string | null };
  client: { id: string; name: string };
  taskId: string | null;
  expectedResult: string;
  counterparty: string;
  proofRequired: string | null;
  ownerId: string;
  backupId: string | null;
  /** A date, yyyy-mm-dd. */
  reviewOn: string;
  state: WaitingState;
  partsTotal: number;
  partsAccepted: number;
  partsToReview: number;
  parts: WaitingPart[];
}

export interface ClientUpdate {
  id: string;
  clientId: string;
  matterId: string | null;
  channel: UpdateChannel;
  body: string;
  status: UpdateStatus;
  sentAt: string | null;
  deliveredAt: string | null;
  failedReason: string | null;
  approvedBy: string | null;
  /** Somebody held it for review: from then on only a reviewer sends it, back in draft too. */
  wasHeld: boolean;
  createdBy: string;
  createdAt: string;
}

export interface ClientPromise {
  id: string;
  client: { id: string; name: string };
  matter: { id: string; name: string } | null;
  words: string;
  audience: { id: string; name: string } | null;
  /** A date, yyyy-mm-dd. */
  dueOn: string;
  ownerId: string;
  source: string | null;
  status: PromiseStatus;
  keptUpdateId: string | null;
}

export interface MatterFollowThrough {
  status: MatterStatus;
  waiting: WaitingItem[];
  updates: ClientUpdate[];
  promises: ClientPromise[];
}

type StatusRow = {
  last_change_at: string | null;
  last_change_kind: string | null;
  last_change_ref: string | null;
  last_change_label: string | null;
  last_change_by: string | null;
  waiting_open: number;
  waiting_partly: number;
  review_parts: number;
  review_updates: number;
  next_task_id: string | null;
  next_task_title: string | null;
  next_task_due_at: string | null;
  next_task_assignee: string | null;
  last_contact_at: string | null;
  last_contact_kind: "call" | "update" | "release" | null;
  last_contact_ref: string | null;
};

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
/** A date column as yyyy-mm-dd, whichever way the driver returns it. */
const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

function toStatus(r: StatusRow): MatterStatus {
  return {
    lastChange:
      r.last_change_at && r.last_change_kind && r.last_change_ref
        ? { at: iso(r.last_change_at)!, kind: r.last_change_kind, ref: r.last_change_ref, label: r.last_change_label ?? "", by: r.last_change_by }
        : null,
    waitingOpen: r.waiting_open,
    waitingPartly: r.waiting_partly,
    reviewParts: r.review_parts,
    reviewUpdates: r.review_updates,
    nextTask: r.next_task_id ? { id: r.next_task_id, title: r.next_task_title ?? "", dueAt: iso(r.next_task_due_at), assigneeId: r.next_task_assignee! } : null,
    lastContact: r.last_contact_at && r.last_contact_kind && r.last_contact_ref ? { at: iso(r.last_contact_at)!, kind: r.last_contact_kind, ref: r.last_contact_ref } : null,
  };
}

type ItemRow = {
  id: string;
  matter_id: string;
  matter_name: string;
  matter_number: string | null;
  client_id: string;
  client_name: string;
  task_id: string | null;
  expected_result: string;
  counterparty: string;
  proof_required: string | null;
  owner_id: string;
  backup_id: string | null;
  review_on: string;
  state: WaitingState;
  parts_total: number;
  parts_accepted: number;
  parts_to_review: number;
};

const ITEM_SELECT = `
  select s.id, s.matter_id, m.name as matter_name, m.number as matter_number, s.client_id, c.name as client_name,
         s.task_id, s.expected_result, s.counterparty, s.proof_required, s.owner_id, s.backup_id, s.review_on,
         s.state, s.parts_total, s.parts_accepted, s.parts_to_review
  from public.waiting_item_status s
  join public.matters m on m.id = s.matter_id
  join public.clients c on c.id = s.client_id`;

async function withParts(q: Queryable, items: ItemRow[]): Promise<WaitingItem[]> {
  if (!items.length) return [];
  const parts = await allRows<{
    id: string;
    item_id: string;
    label: string;
    received_at: string | null;
    received_note: string | null;
    review: PartReview;
    review_note: string | null;
  }>(
    q,
    `select id, item_id, label, received_at, received_note, review, review_note
     from public.waiting_item_parts where item_id = any($1::uuid[]) order by position, created_at`,
    [items.map((i) => i.id)],
  );
  return items.map((i) => ({
    id: i.id,
    matter: { id: i.matter_id, name: i.matter_name, number: i.matter_number },
    client: { id: i.client_id, name: i.client_name },
    taskId: i.task_id,
    expectedResult: i.expected_result,
    counterparty: i.counterparty,
    proofRequired: i.proof_required,
    ownerId: i.owner_id,
    backupId: i.backup_id,
    reviewOn: day(i.review_on),
    state: i.state,
    partsTotal: i.parts_total,
    partsAccepted: i.parts_accepted,
    partsToReview: i.parts_to_review,
    parts: parts
      .filter((p) => p.item_id === i.id)
      .map((p) => ({ id: p.id, label: p.label, receivedAt: iso(p.received_at), receivedNote: p.received_note, review: p.review, reviewNote: p.review_note, asked: null })),
  }));
}

/** With what the client was asked for in the portal, which is read on its own: the list stands without it. */
async function withAsked(items: WaitingItem[]): Promise<WaitingItem[]> {
  const asked = await portalAsked(items.flatMap((i) => i.parts.map((p) => p.id)));
  return items.map((i) => ({ ...i, parts: i.parts.map((p) => ({ ...p, asked: asked.get(p.id) ?? null })) }));
}

type UpdateRow = {
  id: string;
  client_id: string;
  matter_id: string | null;
  channel: UpdateChannel;
  body: string;
  status: UpdateStatus;
  sent_at: string | null;
  delivered_at: string | null;
  failed_reason: string | null;
  approved_by: string | null;
  /** Missing until 20261228001041 is applied. */
  held_at?: string | null;
  created_by: string;
  created_at: string;
};

const toUpdate = (u: UpdateRow): ClientUpdate => ({
  id: u.id,
  clientId: u.client_id,
  matterId: u.matter_id,
  channel: u.channel,
  body: u.body,
  status: u.status,
  sentAt: iso(u.sent_at),
  deliveredAt: iso(u.delivered_at),
  failedReason: u.failed_reason,
  approvedBy: u.approved_by,
  wasHeld: u.status === "held" || Boolean(u.held_at),
  createdBy: u.created_by,
  createdAt: iso(u.created_at)!,
});

type PromiseRow = {
  id: string;
  client_id: string;
  client_name: string;
  matter_id: string | null;
  matter_name: string | null;
  words: string;
  audience_id: string | null;
  audience_name: string | null;
  due_on: string;
  owner_id: string;
  source: string | null;
  status: PromiseStatus;
  kept_update_id: string | null;
};

const PROMISE_SELECT = `
  select p.id, p.client_id, c.name as client_name, p.matter_id, m.name as matter_name, p.words, p.audience_id,
         nullif(concat_ws(' ', pe.first_name, pe.last_name), '') as audience_name, p.due_on, p.owner_id, p.source,
         p.status, p.kept_update_id
  from public.client_promises p
  join public.clients c on c.id = p.client_id
  left join public.matters m on m.id = p.matter_id
  left join public.people pe on pe.id = p.audience_id`;

const toPromise = (p: PromiseRow): ClientPromise => ({
  id: p.id,
  client: { id: p.client_id, name: p.client_name },
  matter: p.matter_id ? { id: p.matter_id, name: p.matter_name ?? "" } : null,
  words: p.words,
  audience: p.audience_id ? { id: p.audience_id, name: p.audience_name ?? "" } : null,
  dueOn: day(p.due_on),
  ownerId: p.owner_id,
  source: p.source,
  status: p.status,
  keptUpdateId: p.kept_update_id,
});

/** The matter's status pane and what it's following through on, or null when the reader can't see it. */
export async function matterFollowThrough(matterId: string): Promise<MatterFollowThrough | null> {
  const found = await asViewer(async (q) => {
    const s = await oneRow<StatusRow>(q, "select * from public.matter_follow_through where matter_id = $1", [matterId]);
    if (!s) return null;
    const [items, updates, promises] = await Promise.all([
      allRows<ItemRow>(q, `${ITEM_SELECT} where s.matter_id = $1 and s.state in ('open', 'partly') order by s.review_on, s.created_at`, [matterId]),
      allRows<UpdateRow>(
        q,
        // The newest 20, and however old it is, one a lawyer hasn't looked at or that didn't go through.
        `select * from (
           select u.*, row_number() over (order by coalesce(delivered_at, sent_at, created_at) desc, id) as nth
           from public.client_updates u where deleted_at is null and matter_id = $1
         ) u where nth <= 20 or status in ('held', 'failed') order by nth`,
        [matterId],
      ),
      allRows<PromiseRow>(q, `${PROMISE_SELECT} where p.deleted_at is null and p.matter_id = $1 and p.status = 'open' order by p.due_on`, [matterId]),
    ]);
    return { status: toStatus(s), waiting: await withParts(q, items), updates: updates.map(toUpdate), promises: promises.map(toPromise) };
  });
  return found && { ...found, waiting: await withAsked(found.waiting) };
}

export type WaitingTab = "attention" | "mine" | "open" | "promises" | "closed";

export interface WaitingQuery {
  tab: WaitingTab;
  matter?: string | null;
  /** Only items with a part waiting for review (the pane's Needs attorney review count). */
  review?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABS = new Set<WaitingTab>(["attention", "mine", "open", "promises", "closed"]);

/** Reads a hand-edited address safely: an unknown tab is Needs attention, a bad id is no filter. */
export function parseWaitingQuery(params: Record<string, string | string[] | undefined>): WaitingQuery {
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const tab = one("tab") as WaitingTab | undefined;
  const matter = one("matter");
  return {
    tab: tab && TABS.has(tab) ? tab : "attention",
    matter: matter && UUID.test(matter) ? matter : null,
    review: one("review") === "1",
  };
}

export interface WaitingList {
  items: WaitingItem[];
  promises: ClientPromise[];
  /** The matter the list is narrowed to, when the reader can see it. */
  matter: { id: string; name: string } | null;
}

/** The firm-wide waiting list, by tab. "Needs attention" is a review date passed or a part waiting for review. */
export async function waitingList(query: WaitingQuery): Promise<WaitingList> {
  const list = await asViewer(async (q, viewer) => {
    const matter = query.matter ? await oneRow<{ id: string; name: string }>(q, "select id, name from public.matters where id = $1 and deleted_at is null", [query.matter]) : null;
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace("?", `$${params.length}`));
    };
    if (matter) add("s.matter_id = ?", matter.id);

    if (query.tab === "promises") {
      const pw = ["p.deleted_at is null", "p.status = 'open'"];
      if (matter) pw.push("p.matter_id = $1");
      const promises = await allRows<PromiseRow>(q, `${PROMISE_SELECT} where ${pw.join(" and ")} order by p.due_on, c.name limit 500`, matter ? [matter.id] : []);
      return { items: [], promises: promises.map(toPromise), matter };
    }

    if (query.tab === "closed") where.push("s.state in ('satisfied', 'cancelled')");
    else where.push("s.state in ('open', 'partly')");
    if (query.tab === "mine") {
      params.push(viewer.id);
      where.push(`(s.owner_id = $${params.length} or s.backup_id = $${params.length})`);
    }
    if (query.tab === "attention") add("(s.review_on < (now() at time zone ?)::date or s.parts_to_review > 0)", viewer.firm.timezone);
    if (query.review) where.push("s.parts_to_review > 0");

    const items = await allRows<ItemRow>(
      q,
      `${ITEM_SELECT} where ${where.join(" and ")} order by s.review_on, c.name, s.created_at limit 500`,
      params,
    );
    return { items: await withParts(q, items), promises: [], matter };
  });
  return { ...list, items: await withAsked(list.items) };
}
