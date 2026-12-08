import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { DATASETS_DIR } from "./datasets";
import { FIXTURES_DIR } from "./fixture-fetch";
import type { CiteCheckOutcome, RunMode } from "./metrics";
import { countsTowardGates, isProvisional, type CiteCheckCase } from "./schema";

/** A hand check of one case against its source, recorded in `datasets/spot-checks.json`. */
export interface SpotCheck {
  caseId: string;
  checkedOn: string;
  checkedBy: string;
  against: string;
  finding: string;
  agrees: boolean;
}

/** What `scripts/build-datasets.ts` records about its own run in `fixtures/sources/build-info.json`. */
export interface BuildInfo {
  builtAt: string;
  requests: Record<string, number>;
  notes: string[];
}

function dirSize(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${dir}${entry.name}`;
    total += entry.isDirectory() ? dirSize(`${path}/`) : statSync(path).size;
  }
  return total;
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** A fixed 5% sample of the counted and provisional cases (by hash of the id), for a human to check. */
export function spotCheckSample(cases: readonly CiteCheckCase[]): CiteCheckCase[] {
  const eligible = cases.filter((c) => countsTowardGates(c) || isProvisional(c));
  const hash = (s: string) => createHash("sha256").update(`spot:${s}`).digest("hex");
  return [...eligible].sort((a, b) => hash(a.id).localeCompare(hash(b.id))).slice(0, Math.ceil(eligible.length * 0.05));
}

export function reportSections(params: {
  cases: readonly CiteCheckCase[];
  outcomes: readonly CiteCheckOutcome[];
  misses: readonly string[];
  mode: RunMode;
}): string[] {
  const { cases, outcomes } = params;
  const sections: string[] = [];

  // Datasets
  const byCategory = new Map<string, { total: number; counted: number; provisional: number; bases: Map<string, number> }>();
  for (const c of cases) {
    const row = byCategory.get(c.category) ?? { total: 0, counted: 0, provisional: 0, bases: new Map() };
    row.total += 1;
    if (countsTowardGates(c)) row.counted += 1;
    if (isProvisional(c)) row.provisional += 1;
    row.bases.set(c.labelBasis, (row.bases.get(c.labelBasis) ?? 0) + 1);
    byCategory.set(c.category, row);
  }
  sections.push(
    "## Datasets",
    "",
    "| Category | Cases | Count toward gates | Provisional | Label basis |",
    "|---|---|---|---|---|",
    ...[...byCategory].map(
      ([cat, r]) =>
        `| ${cat} | ${r.total} | ${r.counted} | ${r.provisional} | ${[...r.bases].map(([b, n]) => `${b} ${n}`).join(", ")} |`,
    ),
    "",
  );

  // Sources and fixtures
  const infoFile = `${FIXTURES_DIR}build-info.json`;
  const info = existsSync(infoFile) ? (JSON.parse(readFileSync(infoFile, "utf8")) as BuildInfo) : null;
  sections.push("## Sources", "");
  if (params.mode === "fixtures") {
    sections.push(`Recorded source fixtures: ${mb(dirSize(FIXTURES_DIR))} on disk (gzipped).`);
    if (info) {
      sections.push(
        `Datasets built ${info.builtAt}. Network requests made by the build: ${Object.entries(info.requests)
          .map(([k, n]) => `${k} ${n}`)
          .join(", ")}.`,
      );
      for (const note of info.notes) sections.push(`- ${note}`);
    }
    const unique = [...new Set(params.misses)];
    const kinds = new Map<string, string[]>();
    for (const m of unique) {
      const kind = m.replace(/\?.*$/, "?…").replace(/\d+/g, "N");
      kinds.set(kind, [...(kinds.get(kind) ?? []), m]);
    }
    sections.push(
      "",
      `Requests with no recording, answered as "unavailable" (never as "not found"): ${unique.length}, by kind. CourtListener cluster, docket and opinion requests are treatment searches, court lookups and opinion text for cases only CourtListener has; most are deliberately not recorded, to stay within CourtListener's request limits, so those checks read "couldn't be checked" in fixture runs; the later-opinion texts the gated cases need are recorded with "pnpm --filter @spector/evals record:cl". CAP misses belong to unreviewed seed cases.`,
      ...[...kinds].map(([kind, list]) => `- \`${kind}\`: ${list.length}${list.length <= 3 ? ` (${list.map((x) => `\`${x}\``).join(", ")})` : ""}`),
    );
  }
  sections.push("");

  // Real cases: which checks passed, treatment aside (treatment searches are not recorded; see Sources).
  const realOutcomes = outcomes.filter((o) => o.category === "real" && o.counted && o.checks);
  const allButTreatment = realOutcomes.filter((o) =>
    (["existence", "metadata", "quote_fidelity", "pin_cite", "proposition_support"] as const).every(
      (k) => o.checks?.[k] === "pass" || ((k === "quote_fidelity" || k === "pin_cite") && o.checks?.[k] === "not_applicable"),
    ),
  ).length;
  if (realOutcomes.length > 0) {
    sections.push(
      "## Real citations, treatment aside",
      "",
      `${allButTreatment} of ${realOutcomes.length} counted real citations passed existence, metadata, quote, pin cite and support (quote and pin cite pass or don't apply). Their badge then turns on treatment alone.`,
      "",
    );
  }

  // Cases that did not get the expected badge, grouped by the first reason.
  const byId = new Map(cases.map((c) => [c.id, c]));
  const off = outcomes.filter((o) => o.actualBadge !== o.expectedBadge || o.notExtracted || o.error);
  const groups = new Map<string, string[]>();
  for (const o of off) {
    const why = o.error
      ? `error: ${o.error}`
      : o.notExtracted
        ? "no case citation found in the brief"
        : `${o.actualBadge}: ${(o.reasons?.[0] ?? "").replace(/\d{4}-\d{2}-\d{2}/g, "DATE").slice(0, 140)}`;
    const key = `${o.category} → ${why}`;
    groups.set(key, [...(groups.get(key) ?? []), o.caseId]);
  }
  sections.push(
    "## Cases that differ from the expected badge",
    "",
    "Grouped by category and the first non-passing check. Expected badges are what a fully working engine should show; for real cases, any badge but red is within the gate.",
    "",
    "| Category → badge: first reason | Cases | Examples |",
    "|---|---|---|",
    ...[...groups]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([k, ids]) => `| ${cell(k)} | ${ids.length} | ${ids.slice(0, 3).join(", ")} |`),
    "",
  );

  // Spot checks
  const sample = spotCheckSample(cases);
  sections.push(
    "## Random 5% spot-check list",
    "",
    "For a human to check against the source whenever someone is available; the gates do not wait on it.",
    "",
    "| Case | Category | Citation | Source |",
    "|---|---|---|---|",
    ...sample.map((c) => `| ${c.id} | ${c.category} | ${cell(c.citation)} | ${cell(c.source)} |`),
    "",
  );
  const spotFile = `${DATASETS_DIR}spot-checks.json`;
  const checks = existsSync(spotFile) ? (JSON.parse(readFileSync(spotFile, "utf8")) as SpotCheck[]) : [];
  if (checks.length > 0) {
    sections.push(
      "## Hand spot-checks",
      "",
      "| Case | Category | Checked against | Finding | Agrees with label |",
      "|---|---|---|---|---|",
      ...checks.map(
        (s) =>
          `| ${s.caseId} | ${byId.get(s.caseId)?.category ?? "?"} | ${cell(s.against)} | ${cell(s.finding)} | ${s.agrees ? "yes" : "**no**"} |`,
      ),
      "",
      `Checked by ${[...new Set(checks.map((s) => s.checkedBy))].join(", ")} on ${[...new Set(checks.map((s) => s.checkedOn))].join(", ")}.`,
      "",
    );
  }
  return sections;
}
