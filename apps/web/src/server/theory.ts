import "server-only";
import type { AssumptionState, ReviewVerdict, TheoryEvidence, TheoryIssue } from "@spector/core";
import type { Queryable } from "@spector/db";
import { isUuid } from "./releases";
import { call, pgCode, row, rows } from "./sql";
import { viewOnlyWords } from "@/server/crm/view-only";

/*
 * Case theory and intake assumptions (O: Firm operations, slice 7), as the signed-in member: the theory only for the
 * matter's lawyers (the database decides), the assumptions for anyone who can open the matter.
 */

export interface TheoryVersion {
  id: string;
  version: number;
  issues: TheoryIssue[];
  assumptions: string[];
  evidence: TheoryEvidence[];
  reason: string;
  restored_from_version: number | null;
  published_by_name: string | null;
  published_at: string;
}
export interface ReviewItem {
  id: string;
  source: "task" | "deadline" | "issue_added" | "issue_removed" | "proposal";
  label: string;
  verdict: ReviewVerdict | null;
  decided_by_name: string | null;
  task_id: string | null;
  event_id: string | null;
}
export interface Assumption {
  id: string;
  question: string;
  state: AssumptionState;
  value: string | null;
  origin: string | null;
  affects: string | null;
  owner_id: string | null;
  owner_name: string | null;
  follow_up: string | null;
  original: { state: AssumptionState; value: string | null };
  revisions: number;
}
export interface IntakeReview {
  id: string;
  milestone: string;
  reviewed_by_name: string | null;
  reviewed_at: string;
}
export interface TheoryPage {
  matter: { id: string; number: string | null; name: string };
  /** Null when the reader isn't one of the matter's lawyers. */
  theory: { versions: TheoryVersion[]; review: ReviewItem[] } | null;
  assumptions: Assumption[];
  reviews: IntakeReview[];
  people: { id: string; name: string }[];
}

const label = (col: string) => `(select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = ${col})`;

export async function theoryPageOn(q: Queryable, matterId: string): Promise<TheoryPage | null> {
  if (!isUuid(matterId)) return null;
  const matter = await row<TheoryPage["matter"] & { lawyer: boolean }>(
    q,
    `select m.id, m.number, m.name,
       exists (select 1 from public.workspace_members w where w.workspace_id = m.workspace_id and w.user_id = auth.uid()
               and w.role::text in ('owner', 'admin', 'attorney')) as lawyer
     from public.matters m where m.id = $1`,
    [matterId],
  );
  if (!matter) return null;
  const { lawyer, ...m } = matter;
  const [versions, assumptions, reviews, people] = await Promise.all([
    lawyer
      ? rows<TheoryVersion>(
          q,
          `select v.id, v.version, v.issues, v.assumptions, v.evidence, v.reason,
             (select o.version from public.case_theory_versions o where o.id = v.restored_from) as restored_from_version,
             ${label("v.published_by")} as published_by_name, v.published_at
           from public.case_theory_versions v where v.matter_id = $1 order by v.version desc`,
          [matterId],
        )
      : Promise.resolve([]),
    rows<Assumption>(
      q,
      `select a.id, a.question, a.state, a.value, a.origin, a.affects, a.owner_id, ${label("a.owner_id")} as owner_name, a.follow_up,
         (select json_build_object('state', r.state, 'value', r.value) from public.intake_assumption_revisions r
          where r.assumption_id = a.id order by r.changed_at, r.id limit 1) as original,
         (select count(*)::int from public.intake_assumption_revisions r where r.assumption_id = a.id) as revisions
       from public.intake_assumptions a where a.matter_id = $1 order by a.created_at, a.id`,
      [matterId],
    ),
    rows<IntakeReview>(
      q,
      `select r.id, r.milestone, ${label("r.reviewed_by")} as reviewed_by_name, r.reviewed_at
       from public.intake_reviews r where r.matter_id = $1 order by r.reviewed_at desc limit 20`,
      [matterId],
    ),
    rows<{ id: string; name: string }>(
      q,
      `select w.user_id as id, coalesce(nullif(p.display_name, ''), p.email) as name
       from public.matters m join public.workspace_members w on w.workspace_id = m.workspace_id
       join public.profiles p on p.id = w.user_id where m.id = $1 order by 2`,
      [matterId],
    ),
  ]);
  // The matter row is only there for someone who can open it, so a lawyer of the firm reads its theory.
  const visible = lawyer;
  const latest = versions[0];
  const review = latest
    ? await rows<ReviewItem>(
        q,
        `select r.id, r.source, r.label, r.verdict, ${label("r.decided_by")} as decided_by_name, r.task_id, r.event_id
         from public.theory_review_items r where r.version_id = $1 order by r.created_at, r.id`,
        [latest.id],
      )
    : [];
  return { matter: m, theory: visible ? { versions, review } : null, assumptions, reviews, people };
}

// ───────────────────────────── writes ─────────────────────────────

export type TheoryInput =
  | { op: "publish"; matter_id: string; issues: TheoryIssue[]; assumptions: string[]; evidence: TheoryEvidence[]; reason: string; base: number }
  | { op: "restore"; version_id: string; reason: string; base: number }
  | { op: "mark"; item_id: string; verdict: ReviewVerdict }
  | { op: "propose"; version_id: string; label: string }
  | {
      op: "add_assumption";
      matter_id: string;
      question: string;
      state: AssumptionState;
      value?: string | null;
      origin?: string | null;
      affects?: string | null;
      owner_id?: string | null;
      follow_up?: string | null;
    }
  | {
      op: "update_assumption";
      assumption_id: string;
      state: AssumptionState;
      value?: string | null;
      origin?: string | null;
      affects?: string | null;
      owner_id?: string | null;
      follow_up?: string | null;
    }
  | { op: "revisit"; matter_id: string; milestone: string };

export class TheoryInvalid extends Error {}
const need = (v: unknown, what = "That isn't there."): string => {
  if (!isUuid(v)) throw new TheoryInvalid(what);
  return v;
};
const optOwner = (v: unknown) => (v == null || v === "" ? null : need(v, "Choose an owner from the list."));
const optDate = (v: unknown) => {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new TheoryInvalid("Choose a follow-up date.");
  return v;
};
const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function theoryWriteOn(q: Queryable, input: TheoryInput): Promise<unknown> {
  switch (input.op) {
    case "publish":
      if (!Number.isInteger(input.base)) throw new TheoryInvalid("Have another look first.");
      return call(q, "public.publish_case_theory($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, $6)", [
        need(input.matter_id),
        JSON.stringify(input.issues ?? []),
        JSON.stringify(input.assumptions ?? []),
        JSON.stringify(input.evidence ?? []),
        input.reason ?? "",
        input.base,
      ]);
    case "restore":
      if (!Number.isInteger(input.base)) throw new TheoryInvalid("Have another look first.");
      return call(q, "public.restore_case_theory($1, $2, $3)", [need(input.version_id), input.reason ?? "", input.base]);
    case "mark":
      return call(q, "public.mark_theory_review($1, $2)", [need(input.item_id), input.verdict]);
    case "propose":
      return call(q, "public.propose_theory_work($1, $2)", [need(input.version_id), input.label ?? ""]);
    case "add_assumption":
      if (!opt(input.question)) throw new TheoryInvalid("Say what the assumption is.");
      return call(q, "public.add_intake_assumption($1, $2, $3, $4, $5, $6, $7, $8::date)", [
        need(input.matter_id),
        input.question.trim().slice(0, 300),
        input.state,
        opt(input.value),
        opt(input.origin),
        opt(input.affects),
        optOwner(input.owner_id),
        optDate(input.follow_up),
      ]);
    case "update_assumption":
      return call(q, "public.update_intake_assumption($1, $2, $3, $4, $5, $6, $7::date)", [
        need(input.assumption_id),
        input.state,
        opt(input.value),
        opt(input.origin),
        opt(input.affects),
        optOwner(input.owner_id),
        optDate(input.follow_up),
      ]);
    case "revisit":
      return call(q, "public.revisit_intake_assumptions($1, $2)", [need(input.matter_id), input.milestone ?? ""]);
    default:
      throw new TheoryInvalid("No such step.");
  }
}

export type TheoryRefusal = { error: "invalid" | "conflict" | "not_found" | "forbidden" | "failed"; message: string };

/** A refusal as the page words it: the database's own sentence where it wrote one for people. */
export function theoryRefusal(err: unknown): TheoryRefusal {
  if (err instanceof TheoryInvalid) return { error: "invalid", message: err.message };
  const hint = (err as { hint?: unknown } | null)?.hint;
  const message = (err as Error | null)?.message ?? "";
  if (hint === "theory_not_found" || hint === "intake_not_found") return { error: "not_found", message };
  if (hint === "theory_stale") return { error: "conflict", message };
  if (hint === "theory_not_lawyer") return { error: "forbidden", message };
  if (hint === "theory_reason" || hint === "intake_value" || hint === "intake_owner") return { error: "invalid", message };
  const code = pgCode(err);
  if (code === "22023" || code === "23514" || code === "22P02" || code === "22007" || code === "22008") return { error: "invalid", message };
  if (code === "23505") return { error: "conflict", message: "Someone published a newer version while you were writing: have another look first." };
  if (code === "42501") return { error: "forbidden", message: viewOnlyWords(err) ?? "You can't do that." };
  return { error: "failed", message: "Something went wrong. Try again." };
}
