"use server";

import { z } from "zod";
import type { RecordRef } from "@/server/crm/timeline";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";

/*
 * What a record's Actions menu does, as in HubSpot: follow it, delete it (with Undo) and restore it.
 * A client the firm has represented, or anyone who is a party on a matter, is kept so conflict
 * checks can find them, and the database refuses to delete them. A deleted record can be restored
 * for 90 days; after that it's removed for good. The page decides what to read again.
 */

export type Done = { ok: true } | { ok: false; message: string };
export type DeleteResult = { ok: true; name: string } | { ok: false; reason: "has_matters" | "is_party" | "failed"; count?: number };
export type RestoreResult = { ok: true } | { ok: false; reason: "restore_expired" | "failed" };

/** A record that can be followed: a client or person now; a matter once matters have records. */
export interface FollowTarget {
  object: "client" | "person" | "matter";
  id: string;
}

const Deletable = z.object({ object: z.enum(["client", "person"]), id: z.uuid() });
const Followable = z.object({ object: z.enum(["client", "person", "matter"]), id: z.uuid() });

const NOUN = { client: "client", person: "person", matter: "matter" } as const;
const KEPT = new Set(["has_matters", "is_party"]);

const fullName = (first: string, last: string | null) => (last ? `${first} ${last}` : first);

/** Follows a record, or stops. Either is done when it's already so. */
export async function setFollowing(target: FollowTarget, on: boolean): Promise<Done> {
  const parsed = Followable.safeParse(target);
  if (!parsed.success) return { ok: false, message: "That can't be followed." };
  const { object, id } = parsed.data;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { error } = on
    ? await supabase
        .from("follows")
        .upsert({ workspace_id: viewer.firm.id, object, record_id: id }, { onConflict: "user_id,object,record_id", ignoreDuplicates: true })
    : await supabase.from("follows").delete().eq("user_id", viewer.id).eq("object", object).eq("record_id", id);
  if (error) {
    if (error.code === "23503") return { ok: false, message: `This ${NOUN[object]} was deleted, or you no longer have access to it.` };
    console.error("[spector] Could not follow or unfollow a record", error);
    return { ok: false, message: on ? "Couldn't follow it. Try again." : "Couldn't stop following it. Try again." };
  }
  return { ok: true };
}

/**
 * Deletes a client or person, for 90 days. Refused, it says why and how many matters keep it, so
 * the page can say so ("It has 2 matters.").
 */
export async function deleteRecord(target: RecordRef): Promise<DeleteResult> {
  const parsed = Deletable.safeParse(target);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const { object, id } = parsed.data;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const firm = viewer.firm.id;
  const stamp = { deleted_at: new Date().toISOString() };

  let name: string | undefined;
  let failure: { code?: string; message: string } | null;
  if (object === "client") {
    const { data, error } = await supabase.from("clients").update(stamp).eq("workspace_id", firm).eq("id", id).is("deleted_at", null).select("name");
    failure = error;
    name = data?.[0]?.name;
  } else {
    const { data, error } = await supabase
      .from("people")
      .update(stamp)
      .eq("workspace_id", firm)
      .eq("id", id)
      .is("deleted_at", null)
      .select("first_name, last_name");
    failure = error;
    const row = data?.[0];
    name = row ? fullName(row.first_name, row.last_name) : undefined;
  }

  if (failure) {
    if (failure.code === "P0001" && KEPT.has(failure.message)) {
      const reason = failure.message as "has_matters" | "is_party";
      return { ok: false, reason, count: await keptBy(reason, object, id, firm) };
    }
    console.error("[spector] Could not delete a record", failure);
    return { ok: false, reason: "failed" };
  }
  // Already deleted, or not this firm's to delete.
  if (name === undefined) return { ok: false, reason: "failed" };
  return { ok: true, name };
}

/** How many matters keep a record: the client's own, or those it's a party on. Undefined if unknown. */
async function keptBy(reason: "has_matters" | "is_party", object: "client" | "person", id: string, firm: string): Promise<number | undefined> {
  const supabase = await createSupabase();
  if (reason === "has_matters") {
    const { count, error } = await supabase.from("matters").select("id", { count: "exact", head: true }).eq("workspace_id", firm).eq("client_id", id);
    return error || !count ? undefined : count;
  }
  const { data, error } = await supabase
    .from("matter_parties")
    .select("matter_id")
    .eq("workspace_id", firm)
    .eq(object === "client" ? "client_id" : "person_id", id);
  return error || !data.length ? undefined : new Set(data.map((p) => p.matter_id)).size;
}

/** Brings back a deleted client or person, as they were. Done if it's already back. */
export async function restoreRecord(target: RecordRef): Promise<RestoreResult> {
  const parsed = Deletable.safeParse(target);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const { object, id } = parsed.data;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const table = object === "client" ? "clients" : "people";
  const { data, error } = await supabase
    .from(table)
    .update({ deleted_at: null })
    .eq("workspace_id", viewer.firm.id)
    .eq("id", id)
    .not("deleted_at", "is", null)
    .select("id");
  if (error) {
    if (error.code === "P0001" && error.message === "restore_expired") return { ok: false, reason: "restore_expired" };
    console.error("[spector] Could not restore a record", error);
    return { ok: false, reason: "failed" };
  }
  if (data.length) return { ok: true };
  // Nothing to restore: an Undo pressed twice finds it already back, which is what was asked.
  const live = await supabase.from(table).select("id").eq("workspace_id", viewer.firm.id).eq("id", id).is("deleted_at", null);
  return live.data?.length ? { ok: true } : { ok: false, reason: "failed" };
}
