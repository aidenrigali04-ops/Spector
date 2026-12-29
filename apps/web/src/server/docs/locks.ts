import "server-only";
import { LOCK_LEASE_MS, type DocJSON } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { onlyViews } from "@/server/crm/view-only";
import { call, row, rows, tryAsMember, type DbError } from "@/server/sql";

/*
 * One editor at a time: a document's lease, as the signed-in person (the route handler at /api/docs/[id]/lock). The
 * database decides, behind the matter walls (supabase/migrations/20261224000300_document_locks.sql): a document
 * behind one answers as a missing one does. Each answer is the lease as the editor needs it next: held (with who
 * asks to edit), or someone else's (with whether this person has asked).
 */

/** Someone asking the holder to hand over. */
export interface EditAsk {
  id: string;
  name: string | null;
}

/** The lease, as an editor shows it. */
export type LockView =
  /** The lease isn't in this database yet (a deploy waiting for its migration): edit as before, with none. */
  | { kind: "off" }
  /**
   * This person holds it. `asks`: who asks to edit, oldest first. `text`: the document as it is now, when the
   * editor asked for it and it's newer than the revision the editor shows (taking the lease after reading, or
   * opening a page kept for Back: it mustn't edit an older revision).
   */
  | { kind: "held"; asks: EditAsk[]; text?: { revision: number; content: DocJSON } }
  /** Someone else holds it, since then. `asking`: this person has asked them to hand over. */
  | { kind: "other"; holder: string | null; since: string | null; asking: boolean };

export type LockResult =
  | { lock: LockView }
  | { released: boolean }
  /** read_only: this person may read the document but not edit it, so the lease isn't theirs to take. */
  | { error: "missing" | "removed" | "invalid" | "read_only" | "failed" };

/** What an editor asks of the lease. */
/** The revision the editor shows: the document's text comes back only when it's newer. */
const after = z.number().int().min(0).optional();

export const LockOp = z.discriminatedUnion("op", [
  /** Take it if it's free or lapsed, renew it if it's this person's; `text` asks for the document as it is now. */
  z.object({ op: z.literal("acquire"), text: z.boolean().optional(), after }),
  /** The holder's heartbeat. Lost (it lapsed and someone took it, or another tab let it go): as acquire. */
  z.object({ op: z.literal("renew") }),
  /** The holder's poll between heartbeats: who asks to edit. No longer theirs: as acquire. */
  z.object({ op: z.literal("check") }),
  /** The editor closing: the holder lets it go; anyone who asked to edit withdraws. */
  z.object({ op: z.literal("release") }),
  /** Ask the holder to hand over. */
  z.object({ op: z.literal("ask") }),
  /** The holder answers a request: Hand over, or Keep editing. */
  z.object({ op: z.literal("answer"), request: z.uuid(), handOver: z.boolean() }),
]);
export type LockOp = z.infer<typeof LockOp>;

const UUID = z.uuid();

/**
 * Who asks to edit, oldest first: only people still there. A request their reader hasn't polled for in a lease's
 * time (its tab went without withdrawing it) has lapsed, and Hand over would refuse it.
 */
const asksOf = (q: Queryable, doc: string) =>
  rows<EditAsk>(
    q,
    `select r.id, p.display_name as name
     from public.document_edit_requests r left join public.profiles p on p.id = r.requester_id
     where r.document_id = $1 and r.answered_at is null
       and r.asked_at > now() - make_interval(secs => $2)
     order by r.created_at, r.id`,
    [doc, LOCK_LEASE_MS / 1000],
  );

async function acquire(
  q: Queryable,
  doc: string,
  withText: boolean,
  shown?: number,
): Promise<LockView> {
  const got = await row<{ held: boolean; holder_name: string | null; since: string | null }>(
    q,
    "select held, holder_name, since from public.document_lock_acquire(doc => $1)",
    [doc],
  );
  if (got?.held) {
    const view: LockView = { kind: "held", asks: await asksOf(q, doc) };
    if (withText) {
      const text = await row<{ revision: number; content: DocJSON }>(
        q,
        "select revision, content from public.documents where id = $1 and revision > $2",
        [doc, shown ?? -1],
      );
      if (text) view.text = text;
    }
    return view;
  }
  const asking = await row<{ id: string }>(
    q,
    `select r.id from public.document_edit_requests r
     where r.document_id = $1 and r.requester_id = (select auth.uid()) and r.answered_at is null`,
    [doc],
  );
  return {
    kind: "other",
    holder: got?.holder_name ?? null,
    since: got?.since ?? null,
    asking: asking !== null,
  };
}

async function run(q: Queryable, doc: string, op: LockOp): Promise<LockResult> {
  switch (op.op) {
    case "acquire":
      return { lock: await acquire(q, doc, op.text === true, op.after) };
    case "renew": {
      const kept = await call<boolean>(q, "public.document_lock_renew(doc => $1)", [doc]);
      return {
        lock: kept ? { kind: "held", asks: await asksOf(q, doc) } : await acquire(q, doc, true),
      };
    }
    case "check": {
      const mine = await row<{ mine: boolean }>(
        q,
        "select l.holder_id = (select auth.uid()) as mine from public.document_locks l where l.document_id = $1",
        [doc],
      );
      return {
        lock: mine?.mine
          ? { kind: "held", asks: await asksOf(q, doc) }
          : await acquire(q, doc, true),
      };
    }
    case "release":
      return { released: await call<boolean>(q, "public.document_lock_release(doc => $1)", [doc]) };
    case "ask":
      await call<string | null>(q, "public.document_edit_request(doc => $1)", [doc]);
      return { lock: await acquire(q, doc, true) };
    case "answer": {
      // The request must be one of this document's: an id from another document is refused as missing.
      const of = await row<{ document_id: string }>(
        q,
        "select document_id from public.document_edit_requests where id = $1",
        [op.request],
      );
      if (of?.document_id !== doc) return { error: "missing" };
      await call<boolean>(q, "public.document_edit_answer(request => $1, hand_over => $2)", [
        op.request,
        op.handOver,
      ]);
      return { lock: await acquire(q, doc, false) };
    }
  }
}

/** Deploy window: the lease's functions or tables aren't in this database yet. */
const LEASE_MISSING = new Set(["42883", "42P01"]);

function lockError(error: DbError): LockResult {
  if (LEASE_MISSING.has(error.code ?? "")) return { lock: { kind: "off" } };
  if (error.code === "P0002") return { error: "missing" };
  if (error.code === "P0001" && error.message === "removed") return { error: "removed" };
  if ((error.code === "P0001" && error.message === "read_only") || onlyViews(error)) return { error: "read_only" };
  if (error.code === "22P02") return { error: "invalid" };
  console.error("[spector] Could not keep a document's lease", error);
  return { error: "failed" };
}

/**
 * Does `input` (a LockOp, as sent) to document `id`'s lease, as the signed-in member, in one transaction. A
 * document behind a wall is missing, as one that isn't there is.
 */
export async function lockDocument(
  id: string,
  input: unknown,
  member: { userId: string },
): Promise<LockResult> {
  const op = LockOp.safeParse(input);
  if (!UUID.safeParse(id).success || !op.success) return { error: "invalid" };
  const { data, error } = await tryAsMember(member.userId, (q) => run(q, id, op.data));
  return error ? lockError(error) : data;
}
