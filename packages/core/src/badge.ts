import { z } from "zod";
import { CHECK_KINDS, type CheckKind, type CheckOutcome, type CheckResult } from "./checks";

/**
 * Trust badge shown on every authority in the app.
 *
 * Colors are reserved for citation status only (product doc, Visual language).
 * - verified:        green — every check passed. Copy: "Verified · no negative treatment found (as of DATE)"
 * - caution:         amber — verified but limited, negative treatment, or uncertain
 * - unverified:      red   — could not verify, or a check failed
 * - out_of_coverage: grey  — outside Spector's verified coverage; NOT a claim that the case is fake
 */
export const Badge = z.enum(["verified", "caution", "unverified", "out_of_coverage"]);
export type Badge = z.infer<typeof Badge>;

/** Higher = worse. Used to take the worst result across checks or citations. */
const BADGE_SEVERITY: Record<Badge, number> = {
  verified: 0,
  out_of_coverage: 1,
  caution: 2,
  unverified: 3,
};

const OUTCOME_TO_BADGE: Record<CheckOutcome, Badge> = {
  pass: "verified",
  not_applicable: "verified",
  out_of_coverage: "out_of_coverage",
  warn: "caution",
  uncertain: "caution",
  fail: "unverified",
};

/** Checks that must have *passed* (not merely be "not applicable") before anything can be green. */
const MUST_PASS: ReadonlySet<CheckKind> = new Set(["existence", "metadata", "proposition_support"]);

export interface BadgeDecision {
  badge: Badge;
  /** The checks that determined the badge (the worst ones). Empty only when the badge is verified. */
  decidingChecks: CheckKind[];
  /** Why the badge is not green, in plain language. Empty when verified. */
  reasons: string[];
}

export function worstBadge(badges: readonly Badge[]): Badge {
  if (badges.length === 0) return "unverified";
  return badges.reduce((worst, b) => (BADGE_SEVERITY[b] > BADGE_SEVERITY[worst] ? b : worst));
}

/**
 * Derive a citation's badge from its check results.
 *
 * Rules (PLAN.md §3.4, product doc "Trust layer"):
 * 1. The badge is the worst outcome across checks.
 * 2. Uncertain always rounds DOWN (to amber), never up.
 * 3. Green requires every one of the six checks to be present. A missing check is treated as
 *    uncertain — the engine never shows green for something it did not check.
 * 4. Existence, metadata and proposition support must actively pass; "not applicable" is not
 *    good enough for those.
 * 5. Nothing at all → red.
 */
export function decideBadge(results: readonly CheckResult[]): BadgeDecision {
  if (results.length === 0) {
    return {
      badge: "unverified",
      decidingChecks: [],
      reasons: ["No checks were run on this citation."],
    };
  }

  const byKind = new Map<CheckKind, CheckResult>();
  for (const r of results) {
    const existing = byKind.get(r.kind);
    // If a check ran twice, keep the worse result: never let a retry silently upgrade a badge.
    if (!existing || BADGE_SEVERITY[OUTCOME_TO_BADGE[r.outcome]] > BADGE_SEVERITY[OUTCOME_TO_BADGE[existing.outcome]]) {
      byKind.set(r.kind, r);
    }
  }

  const scored: Array<{ kind: CheckKind; badge: Badge; reason: string }> = [];
  for (const kind of CHECK_KINDS) {
    const r = byKind.get(kind);
    if (!r) {
      scored.push({ kind, badge: "caution", reason: `The ${label(kind)} check has not run yet.` });
      continue;
    }
    if (MUST_PASS.has(kind) && r.outcome === "not_applicable") {
      scored.push({ kind, badge: "caution", reason: `The ${label(kind)} check must pass, not be skipped.` });
      continue;
    }
    scored.push({ kind, badge: OUTCOME_TO_BADGE[r.outcome], reason: r.reason });
  }

  // A fake or unfindable case is red even if other checks could not run.
  const existence = byKind.get("existence");
  if (existence?.outcome === "fail") {
    return { badge: "unverified", decidingChecks: ["existence"], reasons: [existence.reason] };
  }

  const badge = worstBadge(scored.map((s) => s.badge));
  if (badge === "verified") return { badge, decidingChecks: [], reasons: [] };

  const deciding = scored.filter((s) => s.badge === badge);
  return {
    badge,
    decidingChecks: deciding.map((s) => s.kind),
    reasons: deciding.map((s) => s.reason),
  };
}

function label(kind: CheckKind): string {
  return kind.replace(/_/g, " ");
}

/**
 * The five words a citation's status is shown as, the same on every surface (never by colour alone).
 * A run that did not finish says "Not finished"; that is a run state, not a citation status.
 */
export const STATUS_WORDS = ["Verified", "Needs review", "Not found", "Mismatch", "Unchecked"] as const;
export type StatusWord = (typeof STATUS_WORDS)[number];

/**
 * verified → Verified; caution → Needs review; out_of_coverage → Unchecked.
 * unverified → Not found when the existence check is among the deciding checks, else Mismatch.
 */
export function statusWord(badge: Badge, decidingChecks: readonly CheckKind[]): StatusWord {
  switch (badge) {
    case "verified":
      return "Verified";
    case "caution":
      return "Needs review";
    case "out_of_coverage":
      return "Unchecked";
    case "unverified":
      return decidingChecks.includes("existence") ? "Not found" : "Mismatch";
  }
}
