"use server";

import {
  ASSUMPTION_LIMITS,
  ASSUMPTION_STATES,
  REVIEW_VERDICTS,
  THEORY_LIMITS,
  TheoryContentSchema,
  type AssumptionState,
  type ReviewVerdict,
  type TheoryContent,
} from "@spector/core/case-theory";
import { z } from "zod";
import { call, tryAsViewer } from "@/server/sql";

/*
 * O: Firm operations, slice 7. A matter's case theory and its intake assumptions. Each action runs as the signed-in
 * member; the database decides who reads and publishes (public.case_theory_access), and answers a walled matter as
 * it answers a missing one.
 */

export type TheoryVersion = {
  id: string;
  version: number;
  content: TheoryContent;
  reason: string;
  publishedBy: string;
  publishedAt: string;
  restoredFrom: number | null;
};

export type TheoryReview = {
  id: string;
  kind: "task" | "deadline" | "proposal";
  title: string;
  dueAt: string | null;
  dueDate: string | null;
  /** False once the task or deadline itself is gone: the list keeps what it was. */
  linked: boolean;
  verdict: ReviewVerdict | "proposed" | null;
  note: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
};

export type TheoryView = { access: "publish" | "read"; versions: TheoryVersion[]; reviews: TheoryReview[] };

export type Assumption = {
  id: string;
  topic: string;
  state: AssumptionState;
  value: string | null;
  origin: string | null;
  affects: string | null;
  ownerId: string | null;
  ownerName: string | null;
  followUp: string | null;
  revision: number;
  updatedBy: string;
  updatedAt: string;
  original: { state: AssumptionState; value: string | null; by: string; at: string } | null;
};

export type Revisit = { id: string; milestone: string; note: string | null; by: string; at: string; changed: number };
export type AssumptionsView = { items: Assumption[]; revisits: Revisit[] };

/** What a tab gets: the view, null when the member can't see it, or "error" when it couldn't be loaded. */
export type Loaded<T> = T | null | "error";

const Id = z.uuid();

export async function loadTheory(matterId: string): Promise<Loaded<TheoryView>> {
  if (!Id.safeParse(matterId).success) return null;
  const { data, error } = await tryAsViewer((q) => call<TheoryView | null>(q, "public.matter_case_theory($1)", [matterId]));
  if (error) {
    console.error("[spector] Could not load a case theory", error);
    return "error";
  }
  return data;
}

export type PublishResult =
  | { ok: true; version: number }
  | { ok: false; reason: "invalid" | "reason" | "missing" | "stale" | "unchanged" | "failed"; latest?: number };

const Reason = z.string().trim().min(1).max(THEORY_LIMITS.reason);

/** Publishes a new version, on the version the attorney edited (0 for the first). */
export async function publishTheory(input: { matterId: string; content: TheoryContent; reason: string; base: number }): Promise<PublishResult> {
  const content = TheoryContentSchema.safeParse(input.content);
  if (!Id.safeParse(input.matterId).success || !content.success || !Number.isInteger(input.base) || input.base < 0) return { ok: false, reason: "invalid" };
  if (!Reason.safeParse(input.reason).success) return { ok: false, reason: "reason" };
  const { data, error } = await tryAsViewer((q) =>
    call<{ published: true; version: number } | { published: false; reason: Exclude<PublishResult & { ok: false }, never>["reason"]; latest?: number }>(
      q,
      "public.publish_case_theory($1, $2::jsonb, $3, $4)",
      [input.matterId, JSON.stringify(content.data), input.reason.trim(), input.base],
    ),
  );
  if (error) {
    console.error("[spector] Could not publish a case theory", error);
    return { ok: false, reason: "failed" };
  }
  return data.published ? { ok: true, version: data.version } : { ok: false, reason: data.reason, ...(data.latest !== undefined ? { latest: data.latest } : {}) };
}

/** Restores an old version by publishing its content as a new version. */
export async function restoreTheory(input: { versionId: string; reason: string; base: number }): Promise<PublishResult> {
  if (!Id.safeParse(input.versionId).success || !Number.isInteger(input.base)) return { ok: false, reason: "invalid" };
  if (!Reason.safeParse(input.reason).success) return { ok: false, reason: "reason" };
  const { data, error } = await tryAsViewer((q) =>
    call<{ published: true; version: number } | { published: false; reason: "reason" | "missing" | "stale" | "unchanged"; latest?: number }>(
      q,
      "public.restore_case_theory($1, $2, $3)",
      [input.versionId, input.reason.trim(), input.base],
    ),
  );
  if (error) {
    console.error("[spector] Could not restore a case theory", error);
    return { ok: false, reason: "failed" };
  }
  return data.published ? { ok: true, version: data.version } : { ok: false, reason: data.reason, ...(data.latest !== undefined ? { latest: data.latest } : {}) };
}

export type Done = { ok: true } | { ok: false; reason: "invalid" | "missing" | "failed" };

const Note = z.string().trim().max(1000);

/** Marks a task or deadline on the review list. It changes the list, never the task or the deadline. */
export async function decideReview(input: { id: string; verdict: ReviewVerdict; note: string }): Promise<Done> {
  if (!Id.safeParse(input.id).success || !(REVIEW_VERDICTS as readonly string[]).includes(input.verdict) || !Note.safeParse(input.note).success) {
    return { ok: false, reason: "invalid" };
  }
  const { data, error } = await tryAsViewer((q) =>
    call<{ decided: boolean; reason?: "invalid" | "missing" }>(q, "public.decide_theory_review($1, $2, $3)", [input.id, input.verdict, input.note.trim() || null]),
  );
  if (error) {
    console.error("[spector] Could not mark a theory review", error);
    return { ok: false, reason: "failed" };
  }
  return data.decided ? { ok: true } : { ok: false, reason: data.reason ?? "failed" };
}

/** Proposes new work on the latest version: a line on the list, not a task. */
export async function proposeWork(input: { matterId: string; title: string; note: string }): Promise<Done> {
  const title = z.string().trim().min(1).max(300).safeParse(input.title);
  if (!Id.safeParse(input.matterId).success || !title.success || !Note.safeParse(input.note).success) return { ok: false, reason: "invalid" };
  const { data, error } = await tryAsViewer((q) =>
    call<{ proposed: boolean; reason?: "invalid" | "missing" }>(q, "public.propose_theory_work($1, $2, $3)", [input.matterId, title.data, input.note.trim() || null]),
  );
  if (error) {
    console.error("[spector] Could not propose theory work", error);
    return { ok: false, reason: "failed" };
  }
  return data.proposed ? { ok: true } : { ok: false, reason: data.reason ?? "failed" };
}

/* ───────────────────────────── intake assumptions ───────────────────────────── */

export async function loadAssumptions(matterId: string): Promise<Loaded<AssumptionsView>> {
  if (!Id.safeParse(matterId).success) return null;
  const { data, error } = await tryAsViewer((q) => call<AssumptionsView | null>(q, "public.matter_intake_assumptions($1)", [matterId]));
  if (error) {
    console.error("[spector] Could not load intake assumptions", error);
    return "error";
  }
  return data;
}

const Optional = (max: number) => z.string().trim().max(max).transform((s) => s || null);
const AssumptionInput = z.object({
  topic: z.string().trim().min(1).max(ASSUMPTION_LIMITS.topic),
  state: z.enum(ASSUMPTION_STATES),
  value: Optional(ASSUMPTION_LIMITS.value),
  origin: Optional(ASSUMPTION_LIMITS.origin),
  affects: Optional(ASSUMPTION_LIMITS.affects),
  ownerId: z.uuid().nullable(),
  followUp: z.iso.date().nullable(),
});
export type AssumptionInput = z.input<typeof AssumptionInput>;

export type AssumptionResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "missing" | "known" | "owner" | "stale" | "failed"; revision?: number; id?: string };

export async function addAssumption(matterId: string, item: AssumptionInput): Promise<AssumptionResult> {
  const parsed = AssumptionInput.safeParse(item);
  if (!Id.safeParse(matterId).success || !parsed.success) return { ok: false, reason: "invalid" };
  if (parsed.data.state === "known" && !parsed.data.value) return { ok: false, reason: "known" };
  const { data, error } = await tryAsViewer((q) =>
    call<{ added: boolean; reason?: "invalid" | "missing" | "known" | "owner" }>(q, "public.add_intake_assumption($1, $2::jsonb)", [matterId, JSON.stringify(parsed.data)]),
  );
  if (error) {
    console.error("[spector] Could not add an intake assumption", error);
    return { ok: false, reason: "failed" };
  }
  return data.added ? { ok: true } : { ok: false, reason: data.reason ?? "failed" };
}

export async function updateAssumption(id: string, item: AssumptionInput, seen: number): Promise<AssumptionResult> {
  const parsed = AssumptionInput.safeParse(item);
  if (!Id.safeParse(id).success || !parsed.success || !Number.isInteger(seen)) return { ok: false, reason: "invalid" };
  if (parsed.data.state === "known" && !parsed.data.value) return { ok: false, reason: "known" };
  const { data, error } = await tryAsViewer((q) =>
    call<{ saved: boolean; reason?: "invalid" | "missing" | "known" | "owner" | "stale"; revision?: number }>(
      q,
      "public.update_intake_assumption($1, $2::jsonb, $3)",
      [id, JSON.stringify(parsed.data), seen],
    ),
  );
  if (error) {
    console.error("[spector] Could not save an intake assumption", error);
    return { ok: false, reason: "failed" };
  }
  return data.saved ? { ok: true } : { ok: false, reason: data.reason ?? "failed", ...(data.revision !== undefined ? { revision: data.revision } : {}) };
}

/** Records a look at the assumptions at a milestone, with the changes made in it. All or nothing. */
export async function revisitAssumptions(input: {
  matterId: string;
  milestone: string;
  note: string;
  changes: { id: string; seen: number; item: AssumptionInput }[];
}): Promise<AssumptionResult> {
  const milestone = z.string().trim().min(1).max(ASSUMPTION_LIMITS.milestone).safeParse(input.milestone);
  if (!Id.safeParse(input.matterId).success || !milestone.success || !Note.safeParse(input.note).success) return { ok: false, reason: "invalid" };
  const changes = [];
  for (const c of input.changes) {
    const item = AssumptionInput.safeParse(c.item);
    if (!Id.safeParse(c.id).success || !item.success || !Number.isInteger(c.seen)) return { ok: false, reason: "invalid" };
    if (item.data.state === "known" && !item.data.value) return { ok: false, reason: "known", id: c.id };
    changes.push({ id: c.id, seen: c.seen, item: item.data });
  }
  const { data, error } = await tryAsViewer((q) =>
    call<{ revisited: boolean; reason?: "invalid" | "missing" | "known" | "owner" | "stale"; id?: string }>(
      q,
      "public.revisit_assumptions($1, $2, $3, $4::jsonb)",
      [input.matterId, milestone.data, input.note.trim() || null, JSON.stringify(changes)],
    ),
  );
  if (error) {
    console.error("[spector] Could not revisit intake assumptions", error);
    return { ok: false, reason: "failed" };
  }
  return data.revisited ? { ok: true } : { ok: false, reason: data.reason ?? "failed", ...(data.id ? { id: data.id } : {}) };
}
