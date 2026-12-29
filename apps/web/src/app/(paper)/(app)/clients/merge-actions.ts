"use server";

import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { stopText } from "@/components/crm/merge-rows";
import { takeOutFilesAfterADecline } from "@/server/chat/after-a-decline";
import { mergeCandidates, mergePreview, type DuplicateRecord, type MergeObject, type MergePreview, type MergeStop } from "@/server/crm/merge";
import { viewOnlyWords } from "@/server/crm/view-only";
import { call, tryAsViewer } from "@/server/sql";

/*
 * Duplicates and merge's calls (Task 33): the merge sheet's two records, the merge itself, and a pair marked as
 * not duplicates (and undone). public.merge_records checks and does everything in one transaction, in the
 * person's own name.
 */

export type Done = { ok: true } | { ok: false; message: string };
export type MergeRefusal = "missing" | "not_allowed" | "different_clients" | "failed" | MergeStop;
export type MergeLoad = { ok: true; preview: MergePreview } | { ok: false; message: string };
export type MergeResult = { ok: true; moved: Record<string, number> } | { ok: false; reason: MergeRefusal; message: string };

const Object_ = z.enum(["client", "person"]);
const Id = z.uuid();
const Take = z.array(z.string().regex(/^(?:[a-z_]+|properties\.[a-z][a-z0-9_]{0,39})$/)).max(150);

const GONE = "One of these records was deleted or merged a moment ago.";

/** What each refusal says, in the sheet. */
const REFUSED: Record<Exclude<MergeRefusal, "different_clients" | MergeStop>, string> = {
  missing: GONE,
  not_allowed: "Only the firm's owners, admins and attorneys merge records.",
  failed: "The records weren't merged. Try again.",
};

/** The two records a merge would join, side by side, the kept one first. */
export async function loadMergePreview(input: { object: MergeObject; keep: string; other: string }): Promise<MergeLoad> {
  const parsed = z.object({ object: Object_, keep: Id, other: Id }).safeParse(input);
  if (!parsed.success || parsed.data.keep === parsed.data.other) return { ok: false, message: GONE };
  try {
    const preview = await mergePreview(parsed.data.object, parsed.data.keep, parsed.data.other);
    return preview ? { ok: true, preview } : { ok: false, message: GONE };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't open a merge", err);
    return { ok: false, message: "The merge didn't open. Try again." };
  }
}

/** Merge `other` into `keep`, taking the values listed in `take` from `other`. */
export async function mergeRecords(input: { object: MergeObject; keep: string; other: string; take: string[] }): Promise<MergeResult> {
  const parsed = z.object({ object: Object_, keep: Id, other: Id, take: Take }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "failed", message: REFUSED.failed };
  const { object, keep, other, take } = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => ({
    ...(await call<{ merged: boolean; reason?: MergeRefusal; moved?: Record<string, number> }>(q, "public.merge_records($1, $2, $3, $4)", [object, keep, other, take])),
    firmId: viewer.firm.id,
  }));
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, reason: "failed", message: words };
    // A value the database won't hold (an archived option picked a moment after it was archived), or a record
    // that changed as it merged: nothing moved.
    if (error.code === "23514" || error.code === "40001") return { ok: false, reason: "failed", message: "A picked value can't be saved any more. Review the merge and try again." };
    console.error("[spector] Couldn't merge two records", error);
    return { ok: false, reason: "failed", message: REFUSED.failed };
  }
  if (data.merged) {
    // The client that's kept may have declined AI use, or goes by more names now.
    if (object === "client") takeOutFilesAfterADecline(data.firmId);
    return { ok: true, moved: data.moved ?? {} };
  }
  const reason = data.reason ?? "failed";
  if (reason === "restricted" || reason === "apart" || reason === "walled") return { ok: false, reason, message: stopText(object, reason) };
  if (reason === "different_clients") return { ok: false, reason, message: "These two work at different clients. People at two clients aren't merged: they may be two people." };
  return { ok: false, reason, message: REFUSED[reason] };
}

const Pair = z.object({ object: Object_, a: Id, b: Id }).refine((p) => p.a !== p.b);
const ordered = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

/** Not duplicates: the pair leaves the list for everyone in the firm, until someone undoes it. */
export async function dismissDuplicate(input: { object: MergeObject; a: string; b: string }): Promise<Done> {
  const parsed = Pair.safeParse(input);
  if (!parsed.success) return { ok: false, message: GONE };
  const [low, high] = ordered(parsed.data.a, parsed.data.b);
  const { error } = await tryAsViewer((q, viewer) =>
    q.query(
      `insert into public.duplicate_dismissals (workspace_id, object, low_id, high_id) values ($1, $2, $3, $4)
       on conflict (object, low_id, high_id) do nothing`,
      [viewer.firm.id, parsed.data.object, low, high],
    ),
  );
  if (!error) return { ok: true };
  if (error.code === "42501") return { ok: false, message: GONE };
  console.error("[spector] Couldn't mark a pair as not duplicates", error);
  return { ok: false, message: "The pair wasn't marked. Try again." };
}

export async function undoDismissDuplicate(input: { object: MergeObject; a: string; b: string }): Promise<Done> {
  const parsed = Pair.safeParse(input);
  if (!parsed.success) return { ok: false, message: GONE };
  const [low, high] = ordered(parsed.data.a, parsed.data.b);
  const { error } = await tryAsViewer((q) =>
    q.query("delete from public.duplicate_dismissals where object = $1 and low_id = $2 and high_id = $3", [parsed.data.object, low, high]),
  );
  if (!error) return { ok: true };
  console.error("[spector] Couldn't undo Not duplicates", error);
  return { ok: false, message: "The pair didn't come back. Try again." };
}

/** Records to merge a record with, by name: for a record's Actions, Merge. */
export async function findMergeCandidates(input: { object: MergeObject; query: string; exclude: string }): Promise<DuplicateRecord[]> {
  const parsed = z.object({ object: Object_, query: z.string().max(200), exclude: Id }).safeParse(input);
  if (!parsed.success) return [];
  return mergeCandidates(parsed.data.object, parsed.data.query, parsed.data.exclude);
}
