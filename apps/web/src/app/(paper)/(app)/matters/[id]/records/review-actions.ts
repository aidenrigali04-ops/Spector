"use server";

import {
  getRecordReview,
  latestRecordReview,
  listRecordReviewPages,
  retryFailedReviewPages,
  runRecordReview,
  startRecordReview,
  type RecordReview,
  type RecordReviewPage,
} from "@spector/db";
import { pageMatchesQuestion } from "@spector/core";
import { z } from "zod";
import { errorSummary } from "@/lib/error-summary";
import { firmContext } from "@/lib/firm";
import { viewOnlyWords } from "@/server/crm/view-only";

/*
 * "Review all records" (phase D, slice 5). Every action runs as the signed-in member: the database decides who may
 * read the matter, and a walled matter answers as a missing one. A run reads a batch of pages per call, so stopping
 * is not calling again and resuming is calling again; each page's outcome is decided once.
 */

export type ReviewView = { review: RecordReview; pages: RecordReviewPage[] };
export type ReviewResult = { ok: true; view: ReviewView } | { ok: false; message: string };

const Id = z.uuid();
/** Pages one call reads. Small, so Stop answers quickly and a long review never holds one request. */
const PAGES_PER_CALL = 20;

const NOT_AVAILABLE = "This matter was deleted, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";

async function view(reviewId: string): Promise<ReviewView | null> {
  const { db, member } = await firmContext();
  const review = await getRecordReview(db, member, reviewId);
  if (!review) return null;
  return { review, pages: await listRecordReviewPages(db, member, reviewId) };
}

/** The matter's newest review with its pages; null when there is none (or the matter can't be read). */
export async function latestMatterReview(matterId: string): Promise<ReviewView | null | "error"> {
  if (!Id.safeParse(matterId).success) return null;
  try {
    const { db, member } = await firmContext();
    const latest = await latestRecordReview(db, member, matterId);
    return latest ? await view(latest.id) : null;
  } catch (err) {
    console.error("Couldn't read a matter's record review", errorSummary(err));
    return "error";
  }
}

/** Starts a review of every page, or with `refreshFrom` a refresh that keeps what that review read. */
export async function startMatterReview(matterId: string, refreshFrom?: string): Promise<ReviewResult> {
  if (!Id.safeParse(matterId).success || (refreshFrom !== undefined && !Id.safeParse(refreshFrom).success))
    return { ok: false, message: NOT_AVAILABLE };
  try {
    const { db, member } = await firmContext();
    const started = await startRecordReview(db, member, matterId, { refreshFrom: refreshFrom ?? null });
    if (started.outcome !== "started") return { ok: false, message: NOT_AVAILABLE };
    const v = await view(started.id);
    return v ? { ok: true, view: v } : { ok: false, message: NOT_AVAILABLE };
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Couldn't start a record review", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}

/** Reads the next batch of pending pages. Until the AI phases a page is read without a model. */
export async function continueMatterReview(reviewId: string): Promise<ReviewResult> {
  if (!Id.safeParse(reviewId).success) return { ok: false, message: NOT_AVAILABLE };
  try {
    const { db, member } = await firmContext();
    const run = await runRecordReview(
      db,
      member,
      reviewId,
      (page, question) => ({ matched: question ? pageMatchesQuestion(page.text, question) : null }),
      { maxPages: PAGES_PER_CALL },
    );
    if (!run.review) return { ok: false, message: NOT_AVAILABLE };
    return { ok: true, view: { review: run.review, pages: await listRecordReviewPages(db, member, reviewId) } };
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Couldn't continue a record review", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}

/** Puts the failed pages back in line, to be read again. */
export async function retryMatterReview(reviewId: string): Promise<ReviewResult> {
  if (!Id.safeParse(reviewId).success) return { ok: false, message: NOT_AVAILABLE };
  try {
    const { db, member } = await firmContext();
    await retryFailedReviewPages(db, member, reviewId);
    const v = await view(reviewId);
    return v ? { ok: true, view: v } : { ok: false, message: NOT_AVAILABLE };
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Couldn't retry a record review", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}
