import { RunEvent, type Badge, type CheckKind, type CheckOutcome, type RunEventInput } from "@spector/core";

/**
 * A SAMPLE verification run, shown only where the UI labels it as a sample ("Watch a sample
 * check", the internal design page). It exists so people can see what Specter does before the
 * real checker ships. Every authority below is real except Varghese, which is one of the invented
 * cases from the Mata v. Avianca sanctions order — the point of the demo.
 */

type Check = [CheckKind, CheckOutcome, string, { evidenceText?: string; quotedText?: string }?];

interface SampleCitation {
  id: string;
  rawText: string;
  source?: { id: string; label: string; page?: number };
  checks: Check[];
  badge: Badge;
}

const CITATIONS: SampleCitation[] = [
  {
    id: "palsgraf",
    rawText: "Palsgraf v. Long Island R.R. Co., 248 N.Y. 339, 344 (1928)",
    source: { id: "op-palsgraf", label: "Palsgraf v. Long Island R.R. Co. (N.Y. 1928)", page: 344 },
    checks: [
      ["existence", "pass", "Found in the New York Court of Appeals reports."],
      ["metadata", "pass", "Case name, court and year match the opinion."],
      ["pin_cite", "pass", "The quoted language is on page 344."],
      [
        "quote_fidelity",
        "pass",
        "The quote matches the opinion word for word.",
        {
          evidenceText: "The risk reasonably to be perceived defines the duty to be obeyed",
          quotedText: "The risk reasonably to be perceived defines the duty to be obeyed",
        },
      ],
      ["proposition_support", "pass", "The opinion states this rule of duty at page 344."],
      ["treatment", "pass", "No negative treatment found in Specter's sources."],
    ],
    badge: "verified",
  },
  {
    id: "brown",
    rawText: "Brown v. Board of Education, 347 U.S. 483, 495 (1954)",
    source: { id: "op-brown", label: "Brown v. Board of Education (U.S. 1954)", page: 495 },
    checks: [
      ["existence", "pass", "Found in the United States Reports."],
      ["metadata", "pass", "Case name, court and year match the opinion."],
      ["pin_cite", "pass", "The quoted passage is on page 495."],
      [
        "quote_fidelity",
        "fail",
        "One word differs from the opinion. Fix the quote before filing.",
        {
          evidenceText: "Separate educational facilities are inherently unequal.",
          quotedText: "Separate educational facilities are always unequal.",
        },
      ],
      ["proposition_support", "pass", "The opinion holds that segregated public schools are unconstitutional."],
      ["treatment", "pass", "No negative treatment found in Specter's sources."],
    ],
    badge: "unverified",
  },
  {
    id: "varghese",
    rawText: "Varghese v. China Southern Airlines Co., 925 F.3d 1339 (11th Cir. 2019)",
    checks: [
      [
        "existence",
        "fail",
        "No opinion with this name exists at 925 F.3d 1339. This citation is one of the invented cases in the Mata v. Avianca sanctions order.",
      ],
    ],
    badge: "unverified",
  },
  {
    id: "roe",
    rawText: "Roe v. Wade, 410 U.S. 113 (1973)",
    source: { id: "op-roe", label: "Roe v. Wade (U.S. 1973)" },
    checks: [
      ["existence", "pass", "Found in the United States Reports."],
      ["metadata", "pass", "Case name, court and year match the opinion."],
      ["pin_cite", "not_applicable", "No pin cite was given."],
      ["quote_fidelity", "not_applicable", "Nothing is quoted from this case."],
      ["proposition_support", "pass", "The opinion supports the point as it stood in 1973."],
      [
        "treatment",
        "warn",
        "Overruled by Dobbs v. Jackson Women's Health Organization, 597 U.S. 215 (2022). Don't cite it as current law.",
      ],
    ],
    badge: "caution",
  },
  {
    id: "record",
    rawText: "R. at 14",
    checks: [
      [
        "existence",
        "out_of_coverage",
        "Record cites need the record. Upload it to check this cite; nothing else is affected.",
      ],
    ],
    badge: "out_of_coverage",
  },
];

function buildInputs(): RunEventInput[] {
  const inputs: RunEventInput[] = [
    { type: "run_started", task: "Sample brief: 5 citations", spectorModel: "auto" },
    { type: "step_started", step: "verify" },
  ];
  for (const c of CITATIONS) inputs.push({ type: "citation_extracted", citationId: c.id, rawText: c.rawText });
  for (const c of CITATIONS) {
    if (c.source) {
      inputs.push({ type: "source_opened", citationId: c.id, sourceId: c.source.id, sourceLabel: c.source.label });
      inputs.push({ type: "passage_matched", citationId: c.id, passageId: `${c.source.id}-p`, page: c.source.page });
    }
    for (const [kind, outcome, reason, extra] of c.checks) {
      inputs.push({ type: "check_completed", citationId: c.id, kind, outcome, reason, ...extra });
    }
    inputs.push({ type: "badge_assigned", citationId: c.id, badge: c.badge });
  }
  inputs.push({ type: "step_completed", step: "verify", durationMs: 0 });
  inputs.push({ type: "run_completed", durationMs: 0 });
  return inputs;
}

/** Builds the sample log with realistic spacing (citations found fast, checks slower). */
export function sampleRunEvents(start = Date.UTC(2026, 11, 4, 15, 0, 0)): RunEvent[] {
  let t = start;
  const inputs = buildInputs();
  return inputs.map((input, seq) => {
    const gap = input.type === "citation_extracted" ? 120 : input.type === "check_completed" ? 260 : 380;
    t += seq === 0 ? 0 : gap;
    const withDuration =
      input.type === "run_completed" || input.type === "step_completed"
        ? { ...input, durationMs: t - start }
        : input;
    return RunEvent.parse({ ...withDuration, runId: "sample", seq, at: new Date(t).toISOString() });
  });
}
