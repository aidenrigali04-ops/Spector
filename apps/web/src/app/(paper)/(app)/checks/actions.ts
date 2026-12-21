"use server";

import { fileCheck, getCheckRun, listMatters } from "@spector/db";
import { revalidatePath } from "next/cache";
import {
  FILE_FAILED_COPY,
  FILE_NOT_FOUND_COPY,
  FILE_NOT_YOURS_COPY,
  type FileCheckResult,
  type FilingTarget,
} from "@/lib/check-filing";
import { firmContext } from "@/lib/firm";
import { errorSummary } from "@/lib/error-summary";

/**
 * Filing a check to a matter (F6). Each runs as the signed-in member; the database decides what they may
 * read and change. Signed out: /sign-in; firm database off: not found (`firmContext`).
 */

const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Files check `runId` to matter `matterId`, or moves it there from another matter. A check or matter the
 * member can't read (walled, someone else's unfiled check, or missing) answers the same `FILE_NOT_FOUND_COPY`;
 * a readable check someone else ran answers `FILE_NOT_YOURS_COPY`. The matter's activity records
 * "check_filed" (and "check_unfiled" on the old matter's) in the database. Announce "Filed to <matter.name>".
 */
export async function fileCheckAction(runId: string, matterId: string): Promise<FileCheckResult> {
  const { db, member } = await firmContext();
  if (typeof runId !== "string" || typeof matterId !== "string" || !RUN_ID.test(runId))
    return { ok: false, error: FILE_NOT_FOUND_COPY };
  try {
    const before = await getCheckRun(db, member, runId);
    const outcome = await fileCheck(db, member, runId, matterId);
    if (outcome === "not_found") return { ok: false, error: FILE_NOT_FOUND_COPY };
    if (outcome === "not_allowed") return { ok: false, error: FILE_NOT_YOURS_COPY };
    const after = await getCheckRun(db, member, runId);
    if (!after?.matter) return { ok: false, error: FILE_NOT_FOUND_COPY };
    if (before?.matter && before.matter.id !== after.matter.id)
      revalidatePath(`/matters/${before.matter.id}`);
    revalidatePath(`/matters/${after.matter.id}`);
    return { ok: true, matter: after.matter };
  } catch (err) {
    console.error("Filing a check failed", errorSummary(err));
    return { ok: false, error: FILE_FAILED_COPY };
  }
}

/** The matters the member can read, for the "File to a matter" dialog. Empty: "No matters yet." */
export async function filingTargets(): Promise<FilingTarget[]> {
  const { db, member } = await firmContext();
  return (await listMatters(db, member)).map((m) => ({
    id: m.id,
    name: m.name,
    clientId: m.clientId,
    clientName: m.clientName,
  }));
}
