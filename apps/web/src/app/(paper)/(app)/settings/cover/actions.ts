"use server";

import {
  COVER_ACTIONS,
  coverableMatters,
  coverRefusal,
  decideCoverMove,
  endCover,
  grantCover,
  requestCoverMove,
  reviewCoverFlag,
  type CoverAction,
  type CoverMatter,
  type SpectorDb,
} from "@spector/db";
import { refresh } from "next/cache";
import { firmDbFromEnv } from "@/lib/db";
import { getViewer, type Viewer } from "@/server/viewer";
import { COVER_COPY as COPY, endOfDayIn } from "./cover-copy";

/*
 * Settings → Cover. The database decides every rule (20261224003600_matter_cover.sql: who may grant, approve, end
 * or review); these check the shape of what was sent and pass on its refusals as it words them.
 */

export type CoverResult = { ok: true; message: string } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const refused = (error: string): CoverResult => ({ ok: false, error });

async function session(): Promise<{ viewer: Viewer; db: SpectorDb } | { error: string }> {
  const viewer = await getViewer();
  const db = await firmDbFromEnv();
  if (!db) return { error: COPY.unavailable };
  return { viewer, db };
}

const actorOf = (viewer: Viewer) => ({ userId: viewer.id, firmId: viewer.firm.id });

function failed(err: unknown): CoverResult {
  const sentence = coverRefusal(err);
  if (sentence) return refused(sentence);
  console.error("[spector] Cover change failed", err);
  return refused(COPY.failed);
}

async function run(fn: (s: { viewer: Viewer; db: SpectorDb }) => Promise<void>, message: string): Promise<CoverResult> {
  const s = await session();
  if ("error" in s) return refused(s.error);
  try {
    await fn(s);
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message };
}

export interface GrantForm {
  principalId: string;
  substituteId: string;
  matterIds: string[];
  /** The last day of cover, YYYY-MM-DD, in the firm's time zone. */
  through: string;
  actions: string[];
  onEnd: string;
  note: string;
}

export async function grantCoverAction(form: GrantForm): Promise<CoverResult> {
  if (!isId(form?.principalId) || !isId(form.substituteId)) return refused("Choose whose matters, and who covers them.");
  const matterIds = Array.isArray(form.matterIds) ? form.matterIds.filter(isId) : [];
  if (matterIds.length === 0) return refused("Choose at least one matter.");
  const actions = (Array.isArray(form.actions) ? form.actions : []).filter((a): a is CoverAction =>
    (COVER_ACTIONS as readonly string[]).includes(a),
  );
  const onEnd = form.onEnd === "keep" ? "keep" : "return";
  const note = typeof form.note === "string" ? form.note.slice(0, 500) : "";
  const viewer = await getViewer();
  const expiresAt = endOfDayIn(typeof form.through === "string" ? form.through : "", viewer.firm.timezone);
  if (!expiresAt) return refused("Choose the last day of cover.");
  return run(
    ({ viewer: v, db }) =>
      grantCover(db, actorOf(v), {
        principalId: form.principalId,
        substituteId: form.substituteId,
        matterIds,
        expiresAt,
        actions,
        onEnd,
        note: note || null,
      }).then(() => undefined),
    COPY.granted,
  );
}

/** The matters `principalId` could be covered on, as the viewer reads them. */
export async function coverableMattersAction(principalId: string): Promise<CoverMatter[]> {
  if (!isId(principalId)) return [];
  const s = await session();
  if ("error" in s) return [];
  return coverableMatters(s.db, actorOf(s.viewer), principalId);
}

export async function endCoverAction(coverId: string): Promise<CoverResult> {
  if (!isId(coverId)) return refused(COPY.failed);
  return run(({ viewer, db }) => endCover(db, actorOf(viewer), coverId).then(() => undefined), COPY.ended);
}

export async function requestMoveAction(coverId: string, taskId: string): Promise<CoverResult> {
  if (!isId(coverId) || !isId(taskId)) return refused(COPY.failed);
  return run(({ viewer, db }) => requestCoverMove(db, actorOf(viewer), coverId, taskId).then(() => undefined), COPY.asked);
}

export async function decideMoveAction(moveId: string, approve: boolean, revision: number): Promise<CoverResult> {
  if (!isId(moveId) || typeof approve !== "boolean" || !Number.isInteger(revision)) return refused(COPY.failed);
  return run(({ viewer, db }) => decideCoverMove(db, actorOf(viewer), moveId, approve, revision), approve ? COPY.approved : COPY.declined);
}

export async function reviewFlagAction(moveId: string): Promise<CoverResult> {
  if (!isId(moveId)) return refused(COPY.failed);
  return run(({ viewer, db }) => reviewCoverFlag(db, actorOf(viewer), moveId), COPY.reviewed);
}
