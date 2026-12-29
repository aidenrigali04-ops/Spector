"use server";

import { yearDate } from "@spector/core";
import { z } from "zod";
import { RESTORE_DAYS } from "@/server/crm/client-record";
import type { RecordRef } from "@/server/crm/timeline";
import { viewOnlyWords } from "@/server/crm/view-only";
import { rows, tryAsViewer } from "@/server/sql";

/*
 * What a record's Actions menu does, as in HubSpot: follow it, delete it (with Undo) and restore it.
 * A client the firm has represented, or anyone who is a party on a matter, is kept so conflict
 * checks can find them, and the database refuses to delete them. A deleted record can be restored
 * for 90 days; after that it's removed for good. The page decides what to read again.
 */

export type Done = { ok: true } | { ok: false; message: string };
/**
 * Refused: how many matters keep the record. A client whose matters are all deleted is kept by those,
 * restorable until `deletedUntil` (the last of them, as the firm writes the day); unset when none still is.
 */
export type DeleteResult =
  | { ok: true; name: string }
  | { ok: false; reason: "has_matters" | "is_party" | "on_hold" | "view_only" | "failed"; count?: number; deleted?: boolean; deletedUntil?: string };
export type RestoreResult = { ok: true } | { ok: false; reason: "restore_expired" | "name_taken" | "failed" };

/** A record that can be followed: a client or person now; a matter once matters have records. */
export interface FollowTarget {
  object: "client" | "person" | "matter";
  id: string;
}

const Deletable = z.object({ object: z.enum(["client", "person", "matter"]), id: z.uuid() });
const TABLE = { client: "clients", person: "people", matter: "matters" } as const;
const Followable = z.object({ object: z.enum(["client", "person", "matter"]), id: z.uuid() });

const NOUN = { client: "client", person: "person", matter: "matter" } as const;
const KEPT = new Set(["has_matters", "is_party"]);

const fullName = (first: string, last: string | null) => (last ? `${first} ${last}` : first);

/** Follows a record, or stops. Either is done when it's already so. */
export async function setFollowing(target: FollowTarget, on: boolean): Promise<Done> {
  const parsed = Followable.safeParse(target);
  if (!parsed.success) return { ok: false, message: "That can't be followed." };
  const { object, id } = parsed.data;
  const { error } = await tryAsViewer((q, viewer) =>
    on
      ? q.query(
          `insert into public.follows (workspace_id, object, record_id) values ($1, $2, $3)
           on conflict (user_id, object, record_id) do nothing`,
          [viewer.firm.id, object, id],
        )
      : q.query("delete from public.follows where user_id = $1 and object = $2 and record_id = $3", [viewer.id, object, id]),
  );
  if (error) {
    if (error.code === "23503") return { ok: false, message: `This ${NOUN[object]} was deleted, or you no longer have access to it.` };
    console.error("[spector] Could not follow or unfollow a record", error);
    return { ok: false, message: on ? "Couldn't follow it. Try again." : "Couldn't stop following it. Try again." };
  }
  return { ok: true };
}

/**
 * Deletes a client, person or matter, for 90 days. A client or person can be refused: it says why and
 * how many matters keep it, so the page can say so ("It has 2 matters."). A matter is only while it's on legal hold.
 */
export async function deleteRecord(target: RecordRef): Promise<DeleteResult> {
  const parsed = Deletable.safeParse(target);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const { object, id } = parsed.data;
  const { data: name, error: failure } = await tryAsViewer(async (q, viewer) => {
    if (object === "client" || object === "matter") {
      const r = await rows<{ name: string }>(
        q,
        `update public.${TABLE[object]} set deleted_at = now() where workspace_id = $1 and id = $2 and deleted_at is null returning name`,
        [viewer.firm.id, id],
      );
      return r[0]?.name;
    }
    const r = await rows<{ first_name: string; last_name: string | null }>(
      q,
      "update public.people set deleted_at = now() where workspace_id = $1 and id = $2 and deleted_at is null returning first_name, last_name",
      [viewer.firm.id, id],
    );
    return r[0] ? fullName(r[0].first_name, r[0].last_name) : undefined;
  });

  if (failure) {
    if (viewOnlyWords(failure)) return { ok: false, reason: "view_only" };
    if (failure.code === "P0001" && failure.message === "on_hold") return { ok: false, reason: "on_hold" };
    if (failure.code === "P0001" && KEPT.has(failure.message) && object !== "matter") {
      const reason = failure.message as "has_matters" | "is_party";
      return { ok: false, reason, ...(await keptBy(reason, object, id)) };
    }
    console.error("[spector] Could not delete a record", failure);
    return { ok: false, reason: "failed" };
  }
  // Already deleted, or not this firm's to delete.
  if (name === undefined) return { ok: false, reason: "failed" };
  return { ok: true, name };
}

type KeptBy = { count?: number; deleted?: boolean; deletedUntil?: string };

/**
 * How many matters keep a record: the client's own, or those it's a party on; nothing if unknown. A
 * client's live matters are what its record lists; when it has none, its deleted ones keep it.
 */
async function keptBy(reason: "has_matters" | "is_party", object: "client" | "person", id: string): Promise<KeptBy> {
  const { data } = await tryAsViewer(async (q, viewer): Promise<KeptBy> => {
    if (reason === "is_party") {
      const r = await q.query<{ n: number }>(
        `select count(distinct matter_id)::int as n from public.matter_parties where workspace_id = $1 and ${object === "client" ? "client_id" : "person_id"} = $2`,
        [viewer.firm.id, id],
      );
      const n = r.rows[0]?.n ?? 0;
      return n ? { count: n } : {};
    }
    const matters = await rows<{ deleted_at: string | null }>(q, "select deleted_at from public.matters where workspace_id = $1 and client_id = $2", [
      viewer.firm.id,
      id,
    ]);
    if (!matters.length) return {};
    const live = matters.filter((m) => m.deleted_at === null).length;
    if (live) return { count: live };
    const now = Date.now();
    const restorable = matters.map((m) => Date.parse(m.deleted_at!) + RESTORE_DAYS * 86_400_000).filter((until) => until > now);
    return {
      count: matters.length,
      deleted: true,
      ...(restorable.length ? { deletedUntil: yearDate(new Date(Math.max(...restorable)), new Date(now), viewer.firm.timezone) } : {}),
    };
  });
  return data ?? {};
}

/** Brings back a deleted client, person or matter, as it was. Done if it's already back. */
export async function restoreRecord(target: RecordRef): Promise<RestoreResult> {
  const parsed = Deletable.safeParse(target);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const { object, id } = parsed.data;
  const table = TABLE[object];
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const restored = await q.query(`update public.${table} set deleted_at = null where workspace_id = $1 and id = $2 and deleted_at is not null`, [
      viewer.firm.id,
      id,
    ]);
    if (restored.affectedRows) return true;
    // Nothing to restore: an Undo pressed twice finds it already back, which is what was asked.
    const live = await q.query(`select id from public.${table} where workspace_id = $1 and id = $2 and deleted_at is null`, [viewer.firm.id, id]);
    return live.rows.length > 0;
  });
  if (error) {
    if (error.code === "P0001" && (error.message === "restore_expired" || error.message === "name_taken")) return { ok: false, reason: error.message };
    console.error("[spector] Could not restore a record", error);
    return { ok: false, reason: "failed" };
  }
  return data ? { ok: true } : { ok: false, reason: "failed" };
}
